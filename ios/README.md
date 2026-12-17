# Codecii for iPhone and iPad

The app shows the live site, https://codecii.crusadeandheresy.com, full screen. Every Deploy reaches it straight
away; rebuild the app only when something in this folder changes.

What the app adds over the home-screen web app:
- Codecii in the Share menu's app row and in "Open in" for army lists: New Recruit / BattleScribe .rosz, .ros and
  .json, Quartermaster .qmlist, PDFs, pictures and text files. The list opens on the Armies screen, already read.
- Works offline after the first launch (the site's service worker runs because the site is the app's bound domain).

Files: `Codecii/CodeciiApp.swift` (app and file opening), `Codecii/WebView.swift` (web view, links, alerts, handing
files to the site), `Codecii/Info.plist` (bound domain, file types). The site side is `src/shared.ts`
(`window.codeciiReceiveFiles`). The icon is made by `branding/make-icons.py`.

## Run on your iPhone
1. Open `ios/Codecii.xcodeproj` in Xcode.
2. Plug in the iPhone (or pick it from the device list at the top) and press Run.
   Signing is automatic with team 6XP855KK2Y and bundle ID Crusade-Heresy.Codecii.

## Version numbers
The app's Version (MARKETING_VERSION in the project) matches the site's version in package.json, e.g. 0.9.14; it goes to
1.0 together with the site. The Build number (CURRENT_PROJECT_VERSION) goes up by one for every TestFlight upload.

## Send to TestFlight
1. Once only: create the app record at https://appstoreconnect.apple.com/apps (+ > New App, platform iOS,
   name Codecii, bundle ID Crusade-Heresy.Codecii, SKU codecii).
2. Raise the build number (target Codecii > General > Build) for each upload.
3. Product > Archive, then Distribute App > App Store Connect > Upload.
4. When it has processed, add testers in App Store Connect > TestFlight.
