# AFTERLIV server-to-server integration

This integration is server-only. The Roblox server receives the authoritative
`Player` argument from `RemoteEvent.OnServerEvent`, reads `player.UserId`, and
calls the catalog API with a game Secret. A client never supplies the identity
header or receives the API token.

## Configure the secret

1. In Creator Dashboard, open the correct experience and select **Secrets >
   Create Secret**.
2. Name it exactly `AFTERLIV_API_TOKEN`; use the same randomly generated value
   as the Render service's `AFTERLIV_API_TOKEN`. Use at least 32 random bytes.
3. Restrict the secret to the exact API hostname, for example
   `your-service.onrender.com`; do not use a wildcard unless necessary.
4. In Studio, enable **Allow HTTP Requests** under **Experience Settings >
   Security**.
5. For local collaborative testing, add the secret under Studio's **Local
   Secrets**. Roblox's game Secrets are not available to ordinary local
   playtests or client scripts.

Never put this token in a `LocalScript`, `ReplicatedStorage`, a remote-event
payload, a DataStore, a URL, source control, or logs. Keep the module below in
`ServerScriptService` so it does not replicate to clients. Use HTTPS and replace
the API host placeholder with the final host only after the API is deployed.

Roblox documents the Secret type and `HttpService:GetSecret()` at
[Secrets stores](https://create.roblox.com/docs/cloud-services/secrets) and
[In-game HTTP requests](https://create.roblox.com/docs/cloud-services/http-service).

## Server-side identity and request flow

1. A client may ask to load its own skins through a `RemoteEvent`; it sends no
   `userId`.
2. Roblox invokes `OnServerEvent` with the actual `Player` as the first
   argument. The server script uses only `tostring(player.UserId)`.
3. The server-side module adds `Authorization: Bearer <secret>` and
   `X-Afterliv-Player-Id: <Player.UserId>` to private API requests.
4. The API checks that any body/query `userId`, if supplied, matches the header,
   then scopes operations on the JSON file to that player.
5. The example sends the result only to that same player with `FireClient`.

The API's shared bearer token authenticates the AFTERLIV server, not an
individual Roblox player. The game server is therefore the trust boundary: do
not expose an API that lets clients select an arbitrary `Player` or `userId`.
The example handler ignores all client-supplied arguments and rate-limits
requests.

## Install the example

1. Put `AfterlivCatalogApi.lua` in `ServerScriptService` as a `ModuleScript`.
2. Put `ServerExample.server.lua` beside it as a server `Script`.
3. Create two `RemoteEvent` instances in `ReplicatedStorage` named
   `RequestMySkins` and `MySkinsResult`.
4. In the module, replace `https://YOUR_RENDER_HOST` with the API's HTTPS origin.
5. Call other module methods only from server scripts. Do not copy the module
   into `StarterPlayer`, `StarterGui`, or a client-visible container.

The API module supports player-scoped list/create/update/delete operations and
public share-code load/test operations. It does not retry failed requests
automatically; the caller receives a safe status code so game logic can decide
whether to display a temporary-unavailable message.
