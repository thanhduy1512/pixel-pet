// Pixel Pet: a transparent, click-through window over the screen that shows web/index.html (Dexter),
// plus a menu-bar menu, todos with alarms, idle detection and an optional Claude Code status file.
// Build with ../build.sh (swiftc, no Xcode project).
import Cocoa
import WebKit
import UserNotifications
import Speech
import AVFoundation
import UniformTypeIdentifiers
import Carbon.HIToolbox
import Vision

struct Todo: Codable {
    var id: String
    var text: String
    var due: Double?        // ms since 1970, nil = no deadline
    var created: Double
    var done = false
    var warned = false      // the "in 10 min" heads-up was shown
    var rang = false        // the alarm itself went off
    var doneAt: Double?
}

struct PetError: Error { let message: String; init(_ m: String) { message = m } }

final class PetPanel: NSPanel {
    override var canBecomeKey: Bool { true }   // so the todo input can take typing
    override var canBecomeMain: Bool { false }
}

final class PetWebView: WKWebView {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }  // first click reaches Dexter
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, NSMenuDelegate, UNUserNotificationCenterDelegate {
    var panel: PetPanel!
    var web: PetWebView!
    var statusItem: NSStatusItem!
    var hits: [CGRect] = []
    var dragging = false
    var webReady = false
    var previousApp: NSRunningApplication?
    var todos: [Todo] = []
    var claudeStamp: Double = 0
    var hovering = false
    var snipHotKey: EventHotKeyRef?
    var snipBusy = false
    // voice
    let audio = AVAudioEngine()
    var speechRequest: SFSpeechAudioBufferRecognitionRequest?
    var speechTask: SFSpeechRecognitionTask?
    var silence: Timer?
    var lastHeard = ""
    var listening = false

    let defaults = UserDefaults.standard
    var settingsWindow: NSWindow?
    var settingsWeb: WKWebView?
    /// Size, outfit and look as JSON (see web/appearance.js). Older versions saved only size + outfit.
    var appearanceJSON: String {
        if let s = defaults.string(forKey: "appearance") { return s }
        let size = defaults.integer(forKey: "size"), outfit = defaults.string(forKey: "outfit") ?? "hoodie"
        return "{\"size\": \(size == 0 ? 3 : size), \"outfit\": \"\(outfit.filter { $0.isLetter })\"}"
    }

    lazy var dataDir: URL = {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("PixelPet")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }()
    // past answers for the suggestion feed (newest first)
    var history: [String] {
        get { defaults.stringArray(forKey: "history") ?? [] }
        set { defaults.set(Array(newValue.prefix(50)), forKey: "history") }
    }
    var dueHistory: [String] {
        get { defaults.stringArray(forKey: "dueHistory") ?? [] }
        set { defaults.set(Array(newValue.prefix(12)), forKey: "dueHistory") }
    }
    func remember(_ text: String, in list: [String]) -> [String] {
        [text] + list.filter { $0.caseInsensitiveCompare(text) != .orderedSame }
    }

    var todosURL: URL { dataDir.appendingPathComponent("todos.json") }
    /// Imported pets, one self-contained JSON file each (sheet embedded as a data URL).
    lazy var petsDir: URL = {
        let dir = dataDir.appendingPathComponent("pets")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }()
    // Claude Code hooks write one word here: working | waiting | done (see README).
    let claudeURL = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".pixel-pet/claude")

    // MARK: launch

    /// The bundle ID was com.dexterduong.pixelpet before 0.2.0: copy those settings once (look, position, snip hotkey, history).
    func migrateOldDefaults() {
        guard let id = Bundle.main.bundleIdentifier, id != "com.dexterduong.pixelpet",
              (defaults.persistentDomain(forName: id) ?? [:]).isEmpty,
              let old = defaults.persistentDomain(forName: "com.dexterduong.pixelpet"), !old.isEmpty else { return }
        defaults.setPersistentDomain(old, forName: id)
    }

    func applicationDidFinishLaunching(_ note: Notification) {
        migrateOldDefaults()
        NSApp.setActivationPolicy(.accessory)   // no Dock icon, lives in the menu bar
        loadTodos()
        makePanel()
        makeStatusItem()
        makeMainMenu()
        installSnipHotKey()
        let center = UNUserNotificationCenter.current()
        center.delegate = self
        center.requestAuthorization(options: [.alert, .sound]) { _, _ in }
        Timer.scheduledTimer(withTimeInterval: 1.0 / 30, repeats: true) { [weak self] _ in self?.trackMouse() }
        Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.tick() }
        NotificationCenter.default.addObserver(self, selector: #selector(screensChanged), name: NSApplication.didChangeScreenParametersNotification, object: nil)
    }

    func petFrame() -> NSRect { (NSScreen.main ?? NSScreen.screens[0]).visibleFrame }   // above the Dock, below the menu bar

    func makePanel() {
        let frame = petFrame()
        panel = PetPanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
        panel.hidesOnDeactivate = false
        panel.ignoresMouseEvents = true

        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "pet")
        web = PetWebView(frame: NSRect(origin: .zero, size: frame.size), configuration: config)
        web.setValue(false, forKey: "drawsBackground")
        web.autoresizingMask = [.width, .height]
        panel.contentView = web

        let dir = Bundle.main.resourceURL!.appendingPathComponent("web")
        web.loadFileURL(dir.appendingPathComponent("index.html"), allowingReadAccessTo: dir)
        panel.orderFrontRegardless()
    }

    @objc func screensChanged() { panel.setFrame(petFrame(), display: true) }

    // MARK: click-through: the window takes the mouse only over Dexter or his bubble

    func trackMouse() {
        guard let panel, panel.isVisible else { return }
        let p = NSEvent.mouseLocation, f = panel.frame
        let pt = CGPoint(x: p.x - f.minX, y: f.maxY - p.y)          // top-left origin, same as CSS px
        let over = hits.contains { $0.insetBy(dx: -2, dy: -2).contains(pt) }
        let ignore = !(over || dragging)
        if panel.ignoresMouseEvents != ignore { panel.ignoresMouseEvents = ignore }
        if over != hovering { hovering = over; js("Pet.hover(\(over))") }   // shows the toolbar beside Dexter
    }

    // MARK: messages from the page

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        if message.name == "settings" { return settingsMessage(type, body) }
        switch type {
        case "ready":
            webReady = true
            var pos = ""
            if defaults.object(forKey: "fx") != nil { pos = ", fx: \(defaults.double(forKey: "fx")), fy: \(defaults.double(forKey: "fy"))" }
            js("Pet.set({appearance: \(appearanceJSON), petDef: \(activePetJSON(appearanceJSON))\(pos)})")
            if history.isEmpty { history = todos.reversed().map { $0.text } }
            pushTodos()
        case "pos":   // where you dropped him, as a fraction of the screen
            if let fx = body["fx"] as? Double, let fy = body["fy"] as? Double { defaults.set(fx, forKey: "fx"); defaults.set(fy, forKey: "fy") }
        case "hits":
            hits = (body["rects"] as? [[Double]] ?? []).compactMap { r in r.count == 4 ? CGRect(x: r[0], y: r[1], width: r[2], height: r[3]) : nil }
        case "drag":
            dragging = body["on"] as? Bool ?? false
        case "focus":
            let front = NSWorkspace.shared.frontmostApplication
            if front?.processIdentifier != ProcessInfo.processInfo.processIdentifier { previousApp = front }
            NSApp.activate(ignoringOtherApps: true)
            panel.makeKey()
        case "blur":
            previousApp?.activate()
            previousApp = nil
        case "add":
            guard let t = body["todo"] as? [String: Any], let id = t["id"] as? String, let text = t["text"] as? String else { return }
            let created = t["created"] as? Double ?? nowMs()
            todos.append(Todo(id: id, text: text, due: t["due"] as? Double, created: created))
            history = remember(text, in: history)
            if let dueText = t["dueText"] as? String, !dueText.isEmpty { dueHistory = remember(dueText, in: dueHistory) }
            saveTodos()
        case "done":
            if let id = body["id"] as? String { markDone(id) }
        case "snooze":
            if let id = body["id"] as? String, let i = todos.firstIndex(where: { $0.id == id }) {
                let mins = body["mins"] as? Double ?? 10
                todos[i].due = nowMs() + mins * 60_000
                todos[i].rang = false
                todos[i].warned = true
                saveTodos()
            }
        case "voice":
            if body["on"] as? Bool == true { startVoice() } else { finishVoice() }
        case "snip":
            snip()
        case "copy":   // "Copy again" in the snip bubble
            if let text = body["text"] as? String { NSPasteboard.general.clearContents(); NSPasteboard.general.setString(text, forType: .string) }
        case "log":
            print("[web]", body["msg"] ?? "")
        default: break
        }
    }

    func js(_ code: String) { if webReady { web.evaluateJavaScript(code, completionHandler: nil) } }
    func nowMs() -> Double { Date().timeIntervalSince1970 * 1000 }

    // MARK: once a second: idle time, Claude status, alarms

    func tick() {
        let anyInput = CGEventType(rawValue: ~0)!
        let idle = Int(CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: anyInput))
        var claude = ""
        if let attrs = try? FileManager.default.attributesOfItem(atPath: claudeURL.path), let m = attrs[.modificationDate] as? Date {
            claudeStamp = m.timeIntervalSince1970
            claude = ((try? String(contentsOf: claudeURL, encoding: .utf8)) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if claude == "working" && Date().timeIntervalSince(m) > 15 * 60 { claude = "" }   // stale: session probably ended
        }
        js("Pet.set({idle: \(idle), claude: '\(claude.filter { $0.isLetter })', claudeAt: \(claudeStamp)})")

        let now = nowMs()
        var changed = false
        for i in todos.indices where !todos[i].done {
            guard let due = todos[i].due else { continue }
            if !todos[i].rang && now >= due {
                todos[i].rang = true; changed = true
                ring(todos[i], early: false)
            } else if !todos[i].warned && !todos[i].rang && due - todos[i].created > 30 * 60_000 && now >= due - 10 * 60_000 {
                todos[i].warned = true; changed = true
                ring(todos[i], early: true)
            }
        }
        if changed { saveTodos() }
    }

    func ring(_ todo: Todo, early: Bool) {
        if !panel.isVisible { panel.orderFrontRegardless() }
        NSSound(named: early ? "Tink" : "Glass")?.play()
        let content = UNMutableNotificationContent()
        content.title = early ? "In 10 minutes" : "Dexter: time!"
        content.body = todo.text
        content.sound = nil   // the pet already played one
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: todo.id + (early ? "-early" : ""), content: content, trigger: nil))
        let payload: [String: Any] = ["todo": ["id": todo.id, "text": todo.text, "due": todo.due ?? 0], "early": early]
        if let data = try? JSONSerialization.data(withJSONObject: payload), let json = String(data: data, encoding: .utf8) {
            js("Pet.alarm(\(json))")
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list])
    }

    // MARK: todos on disk (~/Library/Application Support/PixelPet/todos.json)

    func loadTodos() {
        guard let data = try? Data(contentsOf: todosURL), let list = try? JSONDecoder().decode([Todo].self, from: data) else { return }
        let weekAgo = nowMs() - 7 * 86_400_000
        todos = list.filter { !$0.done || ($0.doneAt ?? 0) > weekAgo }
    }

    func saveTodos() {
        let enc = JSONEncoder(); enc.outputFormatting = [.prettyPrinted]
        if let data = try? enc.encode(todos) { try? data.write(to: todosURL, options: .atomic) }
        pushTodos()
    }

    /// Open todos (soonest first) and past answers, for the page's task list, badge and suggestions.
    func pushTodos() {
        let open = todos.filter { !$0.done }.sorted { ($0.due ?? .infinity) < ($1.due ?? .infinity) }
            .map { t -> [String: Any] in ["id": t.id, "text": t.text, "due": t.due ?? NSNull()] }
        let payload: [String: Any] = ["open": open, "history": history, "dueHistory": dueHistory]
        if let data = try? JSONSerialization.data(withJSONObject: payload), let json = String(data: data, encoding: .utf8) {
            js("Pet.todos(\(json))")
        }
    }

    // MARK: voice: macOS speech recognition (on-device when the Mac supports it), text streamed to the page

    func startVoice() {
        SFSpeechRecognizer.requestAuthorization { status in
            DispatchQueue.main.async {
                guard status == .authorized else {
                    return self.voiceError("Speech recognition is off. Allow Pixel Pet in System Settings > Privacy & Security > Speech Recognition.")
                }
                self.beginVoice()
            }
        }
    }

    func beginVoice() {
        stopAudio()
        guard let recognizer = SFSpeechRecognizer(), recognizer.isAvailable else { return voiceError("Speech recognition is not available right now.") }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        if recognizer.supportsOnDeviceRecognition { request.requiresOnDeviceRecognition = true }   // audio stays on the Mac
        let input = audio.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.channelCount > 0 else { return voiceError("No microphone found.") }
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in request.append(buffer) }
        audio.prepare()
        do { try audio.start() } catch { return voiceError("Could not use the microphone. Allow Pixel Pet in System Settings > Privacy & Security > Microphone.") }
        speechRequest = request
        listening = true
        lastHeard = ""
        armSilence(6)   // give up if nothing is said
        speechTask = recognizer.recognitionTask(with: request) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self, self.listening || result?.isFinal == true else { return }
                if let result {
                    self.lastHeard = result.bestTranscription.formattedString
                    self.sendVoice(self.lastHeard, final: result.isFinal)
                    self.armSilence(1.6)   // stop after a short pause
                    if result.isFinal { self.endVoice() }
                } else if error != nil {
                    self.sendVoice(self.lastHeard, final: true)
                    self.endVoice()
                }
            }
        }
    }

    func armSilence(_ secs: TimeInterval) {
        silence?.invalidate()
        silence = Timer.scheduledTimer(withTimeInterval: secs, repeats: false) { [weak self] _ in self?.finishVoice() }
    }

    /// Stop listening and let the recognizer deliver its final text.
    func finishVoice() {
        guard listening else { return }
        stopAudio()
        speechRequest?.endAudio()
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { [weak self] in   // fallback if no final result arrives
            guard let self, self.listening else { return }
            self.sendVoice(self.lastHeard, final: true)
            self.endVoice()
        }
    }

    func endVoice() {
        listening = false
        silence?.invalidate()
        stopAudio()
        speechTask?.cancel(); speechTask = nil; speechRequest = nil
    }

    func stopAudio() {
        if audio.isRunning { audio.stop() }
        audio.inputNode.removeTap(onBus: 0)
    }

    func sendVoice(_ text: String, final: Bool) {
        if let data = try? JSONSerialization.data(withJSONObject: ["text": text, "final": final]), let json = String(data: data, encoding: .utf8) {
            js("Pet.voice(\(json))")
        }
    }

    func voiceError(_ message: String) {
        endVoice()
        if let data = try? JSONSerialization.data(withJSONObject: ["error": message]), let json = String(data: data, encoding: .utf8) {
            js("Pet.voice(\(json))")
        }
    }

    func markDone(_ id: String) {
        guard let i = todos.firstIndex(where: { $0.id == id }) else { return }
        todos[i].done = true; todos[i].doneAt = nowMs()
        saveTodos()
    }

    // MARK: menu bar

    func makeStatusItem() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        statusItem.button?.image = NSImage(systemSymbolName: "pawprint.fill", accessibilityDescription: "Pixel Pet")
        let menu = NSMenu()
        menu.delegate = self
        statusItem.menu = menu
    }

    func menuNeedsUpdate(_ menu: NSMenu) {   // rebuilt every time it opens, so it always shows current todos
        guard menu == statusItem.menu else { return }
        menu.removeAllItems()
        menu.addItem(item("Add todo…", #selector(addTodo), key: "n"))
        menu.addItem(item("Show tasks left", #selector(showList), key: "l"))
        menu.addItem(snipMenuItem())

        let open = todos.filter { !$0.done }.sorted { ($0.due ?? .infinity) < ($1.due ?? .infinity) }
        let todoMenu = NSMenu()
        if open.isEmpty { todoMenu.addItem(NSMenuItem(title: "Nothing to do", action: nil, keyEquivalent: "")) }
        for t in open {
            let it = item("\(t.text)  ·  \(dueLabel(t.due))", #selector(todoClicked(_:)))
            it.representedObject = t.id
            it.toolTip = "Click to mark done"
            todoMenu.addItem(it)
        }
        let todosItem = NSMenuItem(title: "Todos (\(open.count))", action: nil, keyEquivalent: "")
        todosItem.submenu = todoMenu
        menu.addItem(todosItem)
        menu.addItem(.separator())

        menu.addItem(item("Settings…", #selector(openSettings), key: ","))
        menu.addItem(item(panel.isVisible ? "Hide Dexter" : "Show Dexter", #selector(toggleVisible)))
        menu.addItem(.separator())
        menu.addItem(item("Quit Pixel Pet", #selector(NSApplication.terminate(_:)), key: "q", target: NSApp))
    }

    /// "Snip text" with its hotkey shown right-aligned like the other shortcuts (or "(⇧⌘4 is taken)" in the title).
    func snipMenuItem() -> NSMenuItem {
        if snipHotKey == nil { return item("Snip text   (\(snipLabel) is taken)", #selector(snip)) }
        let name = String(snipLabel.drop { "⌃⌥⇧⌘".contains($0) })
        var key: String
        switch name {
        case "Space": key = " "
        case "↩": key = "\r"
        case "⇥": key = "\t"
        default:
            if name.count > 1, name.hasPrefix("F"), let n = Int(name.dropFirst()), (1...12).contains(n) {
                key = String(Character(UnicodeScalar(NSF1FunctionKey + n - 1)!))
            } else { key = name.lowercased() }
        }
        let it = item("Snip text", #selector(snip), key: key)
        var m: NSEvent.ModifierFlags = []
        if snipMods & UInt32(controlKey) != 0 { m.insert(.control) }
        if snipMods & UInt32(optionKey) != 0 { m.insert(.option) }
        if snipMods & UInt32(shiftKey) != 0 { m.insert(.shift) }
        if snipMods & UInt32(cmdKey) != 0 { m.insert(.command) }
        it.keyEquivalentModifierMask = m
        return it
    }

    func item(_ title: String, _ action: Selector, key: String = "", target: AnyObject? = nil) -> NSMenuItem {
        let it = NSMenuItem(title: title, action: action, keyEquivalent: key)
        it.target = target ?? self
        return it
    }

    func dueLabel(_ due: Double?) -> String {
        guard let due else { return "no deadline" }
        let d = Date(timeIntervalSince1970: due / 1000), f = DateFormatter()
        f.dateFormat = Calendar.current.isDateInToday(d) ? "HH:mm" : Calendar.current.isDateInTomorrow(d) ? "'tomorrow' HH:mm" : "EEE d MMM HH:mm"
        return (d < Date() ? "overdue " : "") + f.string(from: d)
    }

    // MARK: snip text: hotkey (default ⇧⌘4, like the standalone Snip app), drag a box, the text in it goes to the clipboard (on-device Vision OCR)

    static let snipDefaultLabel = "⇧⌘4"
    var snipKey: UInt32 { UserDefaults.standard.object(forKey: "snipKey") as? UInt32 ?? UInt32(kVK_ANSI_4) }
    var snipMods: UInt32 { UserDefaults.standard.object(forKey: "snipMods") as? UInt32 ?? UInt32(cmdKey | shiftKey) }
    var snipLabel: String { UserDefaults.standard.string(forKey: "snipLabel") ?? AppDelegate.snipDefaultLabel }
    var snipRecorder: Any?   // key monitor while Settings records a new combo

    func installSnipHotKey() {
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, _, ctx in
            let me = Unmanaged<AppDelegate>.fromOpaque(ctx!).takeUnretainedValue()
            DispatchQueue.main.async { me.snip() }
            return noErr
        }, 1, &spec, Unmanaged.passUnretained(self).toOpaque(), nil)
        registerSnipHotKey()
    }

    func registerSnipHotKey() {
        if let r = snipHotKey { UnregisterEventHotKey(r); snipHotKey = nil }
        let id = EventHotKeyID(signature: OSType(0x50534E50), id: 1)   // 'PSNP'
        if RegisterEventHotKey(snipKey, snipMods, id, GetApplicationEventTarget(), 0, &snipHotKey) != noErr { snipHotKey = nil }
    }

    /// State for the Settings "Snip hotkey" section.
    var snipJSON: String {
        let ok = snipHotKey != nil || snipRecorder != nil
        return "{\"label\": \(jsString(snipLabel)), \"ok\": \(ok), \"isDefault\": \(UserDefaults.standard.object(forKey: "snipKey") == nil), \"default\": \(jsString(AppDelegate.snipDefaultLabel))}"
    }
    func sendSnipState(_ extra: String = "") {
        settingsWeb?.evaluateJavaScript("Settings.snip(Object.assign(\(snipJSON), {\(extra)}))", completionHandler: nil)
    }

    /// Records the next key combo with ⌘, ⌃ or ⌥ (and ⇧ if you like). Esc cancels. The hotkey is unregistered meanwhile,
    /// so pressing the current combo is recorded, not fired.
    func startSnipRecording() {
        stopSnipRecording()
        if let r = snipHotKey { UnregisterEventHotKey(r); snipHotKey = nil }
        snipRecorder = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] e in
            guard let self else { return e }
            let f = e.modifierFlags.intersection(.deviceIndependentFlagsMask)
            if Int(e.keyCode) == kVK_Escape && f.intersection([.command, .control, .option]).isEmpty {
                self.finishSnipRecording(nil); return nil
            }
            guard !f.intersection([.command, .control, .option]).isEmpty else { return nil }   // plain keys: ignored while recording
            var m: UInt32 = 0, s = ""
            if f.contains(.control) { m |= UInt32(controlKey); s += "⌃" }
            if f.contains(.option)  { m |= UInt32(optionKey);  s += "⌥" }
            if f.contains(.shift)   { m |= UInt32(shiftKey);   s += "⇧" }
            if f.contains(.command) { m |= UInt32(cmdKey);     s += "⌘" }
            s += AppDelegate.keyName(e)
            self.finishSnipRecording((UInt32(e.keyCode), m, s))
            return nil
        }
        sendSnipState("recording: true")
    }
    func stopSnipRecording() {
        if let r = snipRecorder { NSEvent.removeMonitor(r); snipRecorder = nil }
    }
    func finishSnipRecording(_ picked: (code: UInt32, mods: UInt32, label: String)?) {
        guard snipRecorder != nil else { return }
        stopSnipRecording()
        if let p = picked {
            UserDefaults.standard.set(p.code, forKey: "snipKey")
            UserDefaults.standard.set(p.mods, forKey: "snipMods")
            UserDefaults.standard.set(p.label, forKey: "snipLabel")
        }
        registerSnipHotKey()
        sendSnipState(picked == nil ? "cancelled: true" : "saved: true")
    }
    func resetSnipHotKey() {
        stopSnipRecording()
        for k in ["snipKey", "snipMods", "snipLabel"] { UserDefaults.standard.removeObject(forKey: k) }
        registerSnipHotKey()
        sendSnipState("saved: true")
    }

    static func keyName(_ e: NSEvent) -> String {
        switch Int(e.keyCode) {
        case kVK_Space: return "Space"
        case kVK_Return: return "↩"
        case kVK_Tab: return "⇥"
        default: break
        }
        let fKeys = [kVK_F1, kVK_F2, kVK_F3, kVK_F4, kVK_F5, kVK_F6, kVK_F7, kVK_F8, kVK_F9, kVK_F10, kVK_F11, kVK_F12]
        if let i = fKeys.firstIndex(of: Int(e.keyCode)) { return "F\(i + 1)" }
        return (e.characters(byApplyingModifiers: []) ?? "?").uppercased()
    }

    @objc func snip() {
        guard !snipBusy else { return }
        snipBusy = true
        js("Pet.snipping()")   // closes his bubble so it is not in the way
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("pixelpet-snip-\(UUID().uuidString).png")
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
        p.arguments = ["-i", "-x", file.path]
        p.terminationHandler = { [weak self] _ in
            let captured = FileManager.default.fileExists(atPath: file.path)
            let text = captured ? AppDelegate.ocr(file) : nil
            try? FileManager.default.removeItem(at: file)
            DispatchQueue.main.async {
                guard let self else { return }
                self.snipBusy = false
                guard captured else { self.js("Pet.snipped({cancel: true})"); return }   // Esc
                guard let text, !text.isEmpty else {
                    NSSound.beep()
                    self.js("Pet.snipped({text: ''})")
                    return
                }
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(text, forType: .string)
                NSSound(named: "Pop")?.play()
                if !self.panel.isVisible { self.panel.orderFrontRegardless() }
                self.js("Pet.snipped({text: \(self.jsString(text))})")
            }
        }
        do { try p.run() } catch { snipBusy = false; NSSound.beep(); js("Pet.snipped({error: 'Could not capture the screen.'})") }
    }

    static func ocr(_ url: URL) -> String? {
        guard let img = NSImage(contentsOf: url),
              let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { return nil }
        let req = VNRecognizeTextRequest()
        req.recognitionLevel = .accurate
        req.usesLanguageCorrection = true
        if #available(macOS 13.0, *) { req.automaticallyDetectsLanguage = true }
        try? VNImageRequestHandler(cgImage: cg).perform([req])
        return (req.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
    }

    @objc func addTodo() {
        if !panel.isVisible { panel.orderFrontRegardless() }
        js("Pet.openTodo()")
    }
    @objc func showList() {
        if !panel.isVisible { panel.orderFrontRegardless() }
        js("Pet.showList()")
    }
    @objc func todoClicked(_ sender: NSMenuItem) { if let id = sender.representedObject as? String { markDone(id) } }
    @objc func openSettings() {
        if settingsWindow == nil {
            let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 720, height: 560), styleMask: [.titled, .closable, .miniaturizable],
                             backing: .buffered, defer: false)
            w.title = "Pixel Pet Settings"
            w.isReleasedWhenClosed = false
            w.appearance = NSAppearance(named: .darkAqua)
            let config = WKWebViewConfiguration()
            config.userContentController.add(self, name: "settings")
            let wv = WKWebView(frame: w.contentView!.bounds, configuration: config)
            wv.autoresizingMask = [.width, .height]
            w.contentView = wv
            let dir = Bundle.main.resourceURL!.appendingPathComponent("web")
            wv.loadFileURL(dir.appendingPathComponent("settings.html"), allowingReadAccessTo: dir)
            w.center()
            NotificationCenter.default.addObserver(forName: NSWindow.willCloseNotification, object: w, queue: .main) { [weak self] _ in
                self?.finishSnipRecording(nil)   // closing Settings mid-recording puts the old hotkey back
            }
            settingsWindow = w; settingsWeb = wv
        }
        NSApp.activate(ignoringOtherApps: true)
        settingsWindow?.makeKeyAndOrderFront(nil)
    }

    func settingsMessage(_ type: String, _ body: [String: Any]) {
        switch type {
        case "ready":
            settingsWeb?.evaluateJavaScript("Settings.load(\(appearanceJSON), \(petsListJSON()), \(snipJSON))", completionHandler: nil)
        case "snipRecord":
            startSnipRecording()
        case "snipCancel":
            finishSnipRecording(nil)
        case "snipReset":
            resetSnipHotKey()
        case "save":   // every change: save it and show it on the pet right away
            guard let value = body["value"], let data = try? JSONSerialization.data(withJSONObject: value),
                  let json = String(data: data, encoding: .utf8) else { return }
            defaults.set(json, forKey: "appearance")
            js("Pet.set({appearance: \(json), petDef: \(activePetJSON(json))})")
        case "close":
            settingsWindow?.close()
        case "import":
            importPet()
        case "savePet":
            guard let def = body["def"] as? [String: Any], let id = def["id"] as? String, let url = petURL(id),
                  let data = try? JSONSerialization.data(withJSONObject: def) else { return }
            try? data.write(to: url, options: .atomic)
        case "removePet":
            if let id = body["id"] as? String, let url = petURL(id) { try? FileManager.default.removeItem(at: url) }
        case "template":
            saveTemplate(body["files"] as? [[String: Any]] ?? [])
        case "export":
            guard let def = body["def"] as? [String: Any] else { return }
            exportPet(def, name: body["filename"] as? String ?? "pet.json")
        default: break
        }
    }

    // MARK: pet files ("pixel-pet/1", see README)

    func petURL(_ id: String) -> URL? {
        let safe = id.filter { $0.isLetter || $0.isNumber || $0 == "-" }
        return safe.isEmpty ? nil : petsDir.appendingPathComponent(safe + ".json")
    }

    func petsListJSON() -> String {
        let files = (try? FileManager.default.contentsOfDirectory(at: petsDir, includingPropertiesForKeys: [.creationDateKey])) ?? []
        let sorted = files.filter { $0.pathExtension == "json" }.sorted {
            let a = (try? $0.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .distantPast
            let b = (try? $1.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .distantPast
            return a < b
        }
        let bodies = sorted.compactMap { try? String(contentsOf: $0, encoding: .utf8) }
        return "[" + bodies.joined(separator: ",") + "]"
    }

    /// The imported pet the appearance points at, as JSON, or "null" for Dexter.
    func activePetJSON(_ appearance: String) -> String {
        guard let data = appearance.data(using: .utf8), let a = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let id = a["pet"] as? String, id != "dexter", let url = petURL(id),
              let body = try? String(contentsOf: url, encoding: .utf8) else { return "null" }
        return body
    }

    func importPet() {
        let panel = NSOpenPanel()
        panel.title = "Import a pet"
        panel.message = "Choose a pixel-pet JSON file. Its sheet image must sit next to it."
        panel.allowedContentTypes = [.json]
        panel.allowsMultipleSelection = false
        NSApp.activate(ignoringOtherApps: true)
        guard panel.runModal() == .OK, let url = panel.url else { return }
        var result: [String: Any]
        do {
            let data = try Data(contentsOf: url)
            guard var def = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw PetError("The file is not a JSON object.") }
            if let sheet = def["sheet"] as? String, !sheet.hasPrefix("data:") {
                def["sheet"] = try sheetDataURL(sheet, besides: url)
            }
            result = ["def": def]
        } catch let e as PetError {
            result = ["error": e.message]
        } catch {
            result = ["error": "The file is not valid JSON."]
        }
        if let data = try? JSONSerialization.data(withJSONObject: result), let json = String(data: data, encoding: .utf8) {
            settingsWeb?.evaluateJavaScript("Settings.imported(\(json))", completionHandler: nil)
        }
    }

    /// Reads the sheet image named in a pet file (relative to the file) and returns it as a data URL.
    func sheetDataURL(_ path: String, besides json: URL) throws -> String {
        let url = URL(fileURLWithPath: path, relativeTo: json.deletingLastPathComponent()).standardizedFileURL
        let types = ["png": "image/png", "gif": "image/gif", "jpg": "image/jpeg", "jpeg": "image/jpeg", "webp": "image/webp"]
        guard let mime = types[url.pathExtension.lowercased()] else { throw PetError("\"sheet\" must be a PNG, GIF, JPEG or WebP image.") }
        guard let data = try? Data(contentsOf: url) else { throw PetError("Could not find the sheet \"\(path)\" next to the JSON file.") }
        guard data.count <= 4_000_000 else { throw PetError("The sheet image is larger than 4 MB.") }
        return "data:\(mime);base64," + data.base64EncodedString()
    }

    /// "Download template": writes a "pixel-pet-template" folder (prompt, pet file, sheets, Mochi example) where you choose.
    func saveTemplate(_ files: [[String: Any]]) {
        let panel = NSOpenPanel()
        panel.title = "Save pet template"
        panel.message = "Choose where to put the \"pixel-pet-template\" folder."
        panel.prompt = "Save Here"
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = true
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        NSApp.activate(ignoringOtherApps: true)
        guard panel.runModal() == .OK, let parent = panel.url else { return }
        let fm = FileManager.default
        var dir = parent.appendingPathComponent("pixel-pet-template"), n = 2
        while fm.fileExists(atPath: dir.path) { dir = parent.appendingPathComponent("pixel-pet-template-\(n)"); n += 1 }
        do {
            try fm.createDirectory(at: dir, withIntermediateDirectories: true)
            for f in files {
                guard let path = f["path"] as? String, !path.contains(".."), !path.hasPrefix("/") else { continue }
                let url = dir.appendingPathComponent(path)
                if let text = f["text"] as? String { try text.write(to: url, atomically: true, encoding: .utf8) }
                else if let b = f["base64"] as? String, let data = Data(base64Encoded: b) { try data.write(to: url, options: .atomic) }
            }
            if let examples = Bundle.main.resourceURL?.appendingPathComponent("examples"), fm.fileExists(atPath: examples.path) {
                try fm.copyItem(at: examples, to: dir.appendingPathComponent("examples"))
            }
            NSWorkspace.shared.activateFileViewerSelecting([dir.appendingPathComponent("PROMPT.md")])
            let shown = dir.path.replacingOccurrences(of: fm.homeDirectoryForCurrentUser.path, with: "~")
            settingsWeb?.evaluateJavaScript("Settings.templateSaved(\(jsString(shown)))", completionHandler: nil)
        } catch {
            settingsWeb?.evaluateJavaScript("Settings.templateSaved('')", completionHandler: nil)
        }
    }

    func jsString(_ s: String) -> String {
        let data = (try? JSONSerialization.data(withJSONObject: [s])) ?? Data("[\"\"]".utf8)
        return String(String(data: data, encoding: .utf8)!.dropFirst().dropLast())
    }

    func exportPet(_ def: [String: Any], name: String) {
        let panel = NSSavePanel()
        panel.title = "Export pet"
        panel.nameFieldStringValue = name
        panel.allowedContentTypes = [.json]
        NSApp.activate(ignoringOtherApps: true)
        guard panel.runModal() == .OK, let url = panel.url,
              let data = try? JSONSerialization.data(withJSONObject: def, options: [.prettyPrinted, .sortedKeys]) else { return }
        try? data.write(to: url, options: .atomic)
    }

    /// Menu-bar apps get no main menu, so copy/paste/close shortcuts would not work in text fields without this one.
    func makeMainMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem(); appItem.submenu = NSMenu()
        appItem.submenu?.addItem(NSMenuItem(title: "Settings…", action: #selector(openSettings), keyEquivalent: ","))
        appItem.submenu?.items.last?.target = self
        appItem.submenu?.addItem(NSMenuItem(title: "Quit Pixel Pet", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))
        main.addItem(appItem)
        let editItem = NSMenuItem(); let edit = NSMenu(title: "Edit"); editItem.submenu = edit
        edit.addItem(NSMenuItem(title: "Undo", action: Selector(("undo:")), keyEquivalent: "z"))
        edit.addItem(NSMenuItem(title: "Redo", action: Selector(("redo:")), keyEquivalent: "Z"))
        edit.addItem(.separator())
        edit.addItem(NSMenuItem(title: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x"))
        edit.addItem(NSMenuItem(title: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c"))
        edit.addItem(NSMenuItem(title: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v"))
        edit.addItem(NSMenuItem(title: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a"))
        main.addItem(editItem)
        let winItem = NSMenuItem(); let win = NSMenu(title: "Window"); winItem.submenu = win
        win.addItem(NSMenuItem(title: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w"))
        main.addItem(winItem)
        NSApp.mainMenu = main
    }
    @objc func toggleVisible() { if panel.isVisible { panel.orderOut(nil) } else { panel.orderFrontRegardless() } }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
