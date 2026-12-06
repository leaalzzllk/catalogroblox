local HttpService = game:GetService("HttpService")

local API_BASE_URL = "https://YOUR_RENDER_HOST"
assert(
	API_BASE_URL:match("^https://") and not API_BASE_URL:find("YOUR_RENDER_HOST", 1, true),
	"Set API_BASE_URL to the deployed HTTPS API origin before use."
)
local AUTHORIZATION_SECRET = HttpService:GetSecret("AFTERLIV_API_TOKEN"):AddPrefix("Bearer ")

local Api = {}

local function validCode(value)
	return typeof(value) == "string"
		and #value > 0
		and #value <= 100
		and value:match("^[A-Za-z0-9_-]+$") ~= nil
end

local function validShareCode(value)
	return typeof(value) == "string"
		and #value <= 32
		and value:match("^[A-Za-z0-9]+%-[A-Za-z0-9]+$") ~= nil
end

local function playerHeaders(player)
	if typeof(player) ~= "Instance" or not player:IsA("Player") then
		return nil
	end

	local userId = tostring(player.UserId)
	if not userId:match("^[1-9]%d*$") then
		return nil
	end

	return {
		Authorization = AUTHORIZATION_SECRET,
		["X-Afterliv-Player-Id"] = userId,
	}
end

local function validItems(items)
	if typeof(items) ~= "table" or #items > 100 then
		return false
	end
	for _, item in ipairs(items) do
		if typeof(item) ~= "table" or not validCode(item.code) then
			return false
		end
		if item.bodyPart ~= nil
			and (typeof(item.bodyPart) ~= "string" or #item.bodyPart > 50) then
			return false
		end
	end
	return true
end

local function request(method, path, player, body)
	local headers = {}
	if player ~= nil then
		headers = playerHeaders(player)
		if not headers then
			return false, "invalid_player"
		end
	end
	if body ~= nil then
		headers["Content-Type"] = "application/json"
	end

	local options = {
		Url = API_BASE_URL .. path,
		Method = method,
		Headers = headers,
	}
	if body ~= nil then
		options.Body = HttpService:JSONEncode(body)
	end

	local sent, response = pcall(function()
		return HttpService:RequestAsync(options)
	end)
	if not sent then
		return false, "transport_error"
	end
	if not response.Success then
		return false, string.format("http_%d", response.StatusCode)
	end
	if response.Body == "" then
		return true, nil
	end

	local decoded, result = pcall(function()
		return HttpService:JSONDecode(response.Body)
	end)
	if not decoded then
		return false, "invalid_json"
	end
	return true, result
end

function Api.getPlayerSkins(player)
	return request("GET", "/skins/user", player)
end

function Api.getPlayerPurchases(player)
	return request("GET", "/skins/user/purchases", player)
end

function Api.getPlayerOutfits(player)
	return request("GET", "/skins/outfits/user", player)
end

function Api.getAvatarInventory(player)
	return request("GET", "/skins/avatar/inventory", player)
end

function Api.getAvatarPreview(player)
	return request("GET", "/skins/avatar/preview", player)
end

function Api.getAvatarBuilderState(player)
	return request("GET", "/skins/avatar/builder-state", player)
end

function Api.equipAvatarItem(player, code, bodyPart, itemType)
	if not validCode(code) or typeof(bodyPart) ~= "string" or #bodyPart < 1 or #bodyPart > 50 then
		return false, "invalid_avatar_item"
	end
	if itemType ~= nil and (typeof(itemType) ~= "string" or #itemType > 50) then
		return false, "invalid_avatar_item"
	end
	return request("POST", "/skins/avatar/equip", player, {
		code = code,
		bodyPart = bodyPart,
		itemType = itemType,
	})
end

function Api.unequipAvatarItem(player, bodyPart)
	if typeof(bodyPart) ~= "string" or #bodyPart < 1 or #bodyPart > 50 then
		return false, "invalid_avatar_item"
	end
	return request("POST", "/skins/avatar/unequip", player, { bodyPart = bodyPart })
end

function Api.createOutfit(player, name, items)
	items = items or {}
	if typeof(name) ~= "string" or #name < 1 or #name > 100 or not validItems(items) then
		return false, "invalid_outfit"
	end
	return request("POST", "/skins/outfits", player, { name = name, items = items })
end

function Api.updateOutfit(player, shareCode, changes)
	if not validShareCode(shareCode) or typeof(changes) ~= "table" then
		return false, "invalid_outfit"
	end
	local payload = {}
	if changes.name ~= nil then
		if typeof(changes.name) ~= "string" or #changes.name < 1 or #changes.name > 100 then
			return false, "invalid_outfit"
		end
		payload.name = changes.name
	end
	if changes.items ~= nil then
		if not validItems(changes.items) then
			return false, "invalid_outfit"
		end
		payload.items = changes.items
	end
	if next(payload) == nil then
		return false, "invalid_outfit"
	end
	return request("PATCH", "/skins/outfits/" .. shareCode, player, payload)
end

function Api.purchaseOutfit(player, shareCode)
	if not validShareCode(shareCode) then
		return false, "invalid_share_code"
	end
	return request("POST", "/skins/outfits/" .. shareCode .. "/purchase", player, {})
end

function Api.favoriteOutfit(player, shareCode)
	if not validShareCode(shareCode) then
		return false, "invalid_share_code"
	end
	return request("POST", "/skins/outfits/" .. shareCode .. "/favorite", player, {})
end

function Api.deleteOutfit(player, shareCode)
	if not validShareCode(shareCode) then
		return false, "invalid_share_code"
	end
	return request("DELETE", "/skins/outfits/" .. shareCode, player)
end

function Api.loadSharedOutfit(shareCode)
	if not validShareCode(shareCode) then
		return false, "invalid_share_code"
	end
	return request("GET", "/skins/outfits/" .. shareCode)
end

function Api.testSharedOutfit(shareCode)
	if not validShareCode(shareCode) then
		return false, "invalid_share_code"
	end
	return request("POST", "/skins/outfits/" .. shareCode .. "/test", nil, {})
end

function Api.claimSkin(player, skinCode)
	if not validCode(skinCode) then
		return false, "invalid_skin_code"
	end
	return request("POST", "/skins/" .. skinCode .. "/claim", player, {})
end

function Api.purchaseSkin(player, skinCode)
	if not validCode(skinCode) then
		return false, "invalid_skin_code"
	end
	return request("POST", "/skins/" .. skinCode .. "/purchase", player, {})
end

function Api.equipSkin(player, skinCode)
	if not validCode(skinCode) then
		return false, "invalid_skin_code"
	end
	return request("POST", "/skins/" .. skinCode .. "/equip", player, {})
end

function Api.unequipSkin(player, skinCode)
	if not validCode(skinCode) then
		return false, "invalid_skin_code"
	end
	return request("POST", "/skins/" .. skinCode .. "/unequip", player, {})
end

return Api
