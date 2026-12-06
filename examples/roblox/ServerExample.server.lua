local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")

local AfterlivApi = require(script.Parent:WaitForChild("AfterlivCatalogApi"))
local requestMySkins = ReplicatedStorage:WaitForChild("RequestMySkins")
local mySkinsResult = ReplicatedStorage:WaitForChild("MySkinsResult")
local lastRequestAt = {}
local REQUEST_COOLDOWN_SECONDS = 3

requestMySkins.OnServerEvent:Connect(function(player)
	local now = os.clock()
	local previousRequest = lastRequestAt[player]
	if previousRequest and now - previousRequest < REQUEST_COOLDOWN_SECONDS then
		return
	end
	lastRequestAt[player] = now

	local succeeded, result = AfterlivApi.getPlayerSkins(player)
	if player.Parent then
		if succeeded then
			mySkinsResult:FireClient(player, { ok = true, data = result })
		else
			mySkinsResult:FireClient(player, { ok = false, error = result })
		end
	end
end)

Players.PlayerRemoving:Connect(function(player)
	lastRequestAt[player] = nil
end)
