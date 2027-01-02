# Built-in TR playlist

The TR playlist is bundled into the Koora Live frontend and is included in the web, Windows, and Android builds. No server-side environment variables, remote playlist URL, or per-device import are required.

The bundled data includes the Turkish channel groups and VIP/event groups from the original `tr.m3u8` source. beIN channels and live-event groups are ordered first. The app decodes a lightweight obfuscation layer at runtime; because playback happens on the user's device, this is only casual concealment and cannot prevent a determined user from extracting stream URLs.

Only use streams you are authorized to access and share. The original playlist previously contained upstream access credentials; rotate those credentials because the source file existed in public Git history. Removing or obfuscating the current copy does not erase old Git history.
