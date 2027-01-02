# TR playlist setup

The built-in TR tab is loaded by the existing Node server; users do not import an M3U file on each device. Configure these server-side variables in the deployment running `server.ts`:

- `TR_PLAYLIST_URL`: private URL of a playlist you are authorized to use.
- `TR_PROXY_SECRET`: long random secret (32+ characters). Never expose it through a `VITE_*` variable or commit its value.

The server filters Turkish and VIP groups, prioritizes beIN and event groups, and encrypts upstream URLs into opaque proxy tokens. HLS child manifests and segments are rewritten through the existing proxy.

This requires the app's existing Node/Express runtime; static-only hosting cannot run the endpoint. There is no per-device import. Encryption hides upstream URLs from casual inspection, but cannot make a playing stream impossible to capture. Use only streams you are authorized to access and share. Rotate any credentials previously committed to a public repository; deleting a file does not erase Git history.
