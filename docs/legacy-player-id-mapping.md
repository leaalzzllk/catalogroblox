# Manual mapping of legacy player IDs

This report was generated from `data/skins.json` on 2026-12-06. It identifies
two distinct `userId` values that are not numeric Roblox IDs. No replacement ID
has been inferred or written.

Source file SHA-256:

```text
72807E405BD722D1098CB263D6AB0BC0994C2552CFE5D7353E76620ED36FEA2
```

## Records requiring review

| Legacy `userId` | Collection / record | Associated data | Roblox ID mapping |
|---|---|---|---|
| `user-builder-isolated` | `avatarStates[0]` | Inventory contains skin code `EAFKXK3G` (`Cabelo Azul`), slot `hair`; the same item is equipped in the `hair` slot. No claim, purchase, outfit, or skin `equippedBy` association was found for this ID. | **Pending manual identification** |
| `user-77` | `outfits[0]` | Outfit ID `1786248327126`, name `Outfit Teste`, share code `Q0B0UV-6SDY`; contains `ITEM-001` in `hat` and `ITEM-002` in `face`. No claim, purchase, avatar-state, or skin `equippedBy` association was found for this ID. | **Pending manual identification** |

The file contains 7 skins, 0 claims, 0 purchases, 1 avatar state, and 1 outfit.
These strings look like test/development identifiers, but the file alone cannot
prove that. Treat them as unresolved, not as evidence for any Roblox account.

## Manual resolution procedure

1. Identify each owner from an authoritative AFTERLIV/game-server record or
   directly from the user. Do not derive a Roblox ID from the legacy string,
   outfit name, item names, share code, or timestamps.
2. Record the verified Roblox numeric ID beside the matching legacy ID in this
   report and retain the evidence/source used for the match.
3. Before changing any data, take a fresh backup and confirm the mapping with
   the project owner.
4. Apply only the confirmed mapping to the corresponding player association.
   Do not merge records if ownership cannot be proven; retain them under the
   legacy text ID until resolved.

The PostgreSQL importer preserves these legacy IDs as text and does not invent
numeric IDs. The authenticated API accepts numeric Roblox IDs for new player
operations, so unresolved legacy records will remain stored but cannot be
listed or modified through those owner-scoped routes until manually mapped.
