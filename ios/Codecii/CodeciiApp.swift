//
//  CodeciiApp.swift
//  Codecii
//
//  The iPhone and iPad app: Codecii's live site (codecii.crusadeandheresy.com) in a full-screen web view, so every
//  Deploy reaches the app at once. What the app adds: Codecii in the Share menu and "Open in" for army lists
//  (New Recruit and BattleScribe .rosz/.ros/.json, Quartermaster .qmlist, PDFs, pictures, text). A shared list is
//  handed to the web app, which opens it on the Armies screen and reads it like an upload.
//

import SwiftUI

@main
struct CodeciiApp: App {
    @StateObject private var web = WebModel()

    var body: some Scene {
        WindowGroup {
            WebContainer(model: web)
                .ignoresSafeArea()
                .background(Color.codeciiBackground.ignoresSafeArea())
                .onOpenURL { url in web.receive(url) }
        }
    }
}

extension Color {
    static let codeciiBackground = Color(red: 0x11 / 255, green: 0x13 / 255, blue: 0x17 / 255)
}
