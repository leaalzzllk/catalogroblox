CREATE TABLE players (
  roblox_user_id TEXT PRIMARY KEY,
  state JSONB NOT NULL DEFAULT '{"claims":[],"purchases":[],"avatarState":null}'::jsonb
    CHECK (jsonb_typeof(state) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE skins (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  data JSONB NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX skins_created_at_idx ON skins (created_at ASC);

CREATE TABLE outfits (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES players (roblox_user_id),
  name TEXT NOT NULL,
  share_code TEXT NOT NULL UNIQUE,
  items JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(items) = 'array'),
  favorites JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(favorites) = 'array'),
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(extra_data) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX outfits_owner_created_idx ON outfits (owner_id, created_at DESC);
