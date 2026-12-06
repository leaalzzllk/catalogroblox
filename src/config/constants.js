'use strict';

/**
 * Mapeamentos baseados na documentacao oficial da Marketplace API do Roblox:
 * https://create.roblox.com/docs/projects/assets/api (Creator Store queries)
 *
 * Endpoint oficial de busca:
 *   GET https://catalog.roblox.com/v1/search/items/details
 *
 * Endpoint oficial de thumbnails:
 *   GET https://thumbnails.roblox.com/v1/assets
 *   GET https://thumbnails.roblox.com/v1/bundles/icons
 */

// Category (parametro "Category" da Marketplace API)
const CATEGORY = {
  featured: 0,
  all: 1,
  collectibles: 2,
  clothing: 3,
  bodyparts: 4,
  gear: 5,
  accessories: 11,
  avataranimations: 12,
  animations: 12,
  communitycreations: 13,
};

// Subcategory (parametro "Subcategory" da Marketplace API)
const SUBCATEGORY = {
  featured: 0,
  all: 1,
  collectibles: 2,
  clothing: 3,
  bodyparts: 4,
  gear: 5,
  hats: 9,
  faces: 10,
  shirts: 12,
  tshirts: 13,
  pants: 14,
  heads: 15,
  accessories: 19,
  hairaccessories: 20,
  faceaccessories: 21,
  neckaccessories: 22,
  shoulderaccessories: 23,
  frontaccessories: 24,
  backaccessories: 25,
  waistaccessories: 26,
  avataranimations: 27,
  animations: 27,
  bundles: 37,
  animationbundles: 38,
  emoteanimations: 39,
  communitycreations: 40,
  melee: 41,
  ranged: 42,
  explosive: 43,
  powerup: 44,
  navigation: 45,
  musical: 46,
  social: 47,
  building: 48,
  transport: 49,
  headaccessories: 54,
  classictshirts: 55,
  classicshirts: 56,
  classicpants: 57,
  tshirtaccessories: 58,
  shirtaccessories: 59,
  pantsaccessories: 60,
  jacketaccessories: 61,
  sweateraccessories: 62,
  shortsaccessories: 63,
  shoesbundles: 64,
  dressskirtaccessories: 65,
  dynamicheads: 66,
};

// Atalhos amigaveis expostos pela nossa API em GET /catalog/:type
// Cada atalho aponta para uma Subcategory oficial do Roblox.
const SORT_TYPE = {
  relevance: 0,
  favorited: 1,
  sales: 2,
  updated: 3,
  priceasc: 4,
  pricedesc: 5,
};

const CATALOG_TYPE_SHORTCUTS = {
  featured: {
    category: CATEGORY.featured,
    route: '/catalog/featured',
    query: { category: 'featured' },
  },
  hats: {
    subcategory: SUBCATEGORY.hats,
    category: CATEGORY.clothing,
    route: '/catalog/hats',
    query: { category: 'clothing', subcategory: 'hats' },
  },
  hair: {
    subcategory: SUBCATEGORY.hairaccessories,
    category: CATEGORY.accessories,
    route: '/catalog/hair',
    query: { category: 'accessories', subcategory: 'hairaccessories' },
  },
  cabelo: {
    subcategory: SUBCATEGORY.hairaccessories,
    category: CATEGORY.accessories,
    route: '/catalog/cabelo',
    query: { category: 'accessories', subcategory: 'hairaccessories' },
  },
  faces: {
    subcategory: SUBCATEGORY.faces,
    category: CATEGORY.bodyparts,
    route: '/catalog/faces',
    query: { category: 'bodyparts', subcategory: 'faces' },
  },
  accessories: {
    subcategory: SUBCATEGORY.accessories,
    category: CATEGORY.accessories,
    route: '/catalog/accessories',
    query: { category: 'accessories', subcategory: 'accessories' },
  },
  acessorios: {
    subcategory: SUBCATEGORY.accessories,
    category: CATEGORY.accessories,
    route: '/catalog/acessorios',
    query: { category: 'accessories', subcategory: 'accessories' },
  },
  shirts: {
    subcategory: SUBCATEGORY.shirts,
    category: CATEGORY.clothing,
    route: '/catalog/shirts',
    query: { category: 'clothing', subcategory: 'shirts' },
  },
  tshirts: {
    subcategory: SUBCATEGORY.tshirts,
    category: CATEGORY.clothing,
    route: '/catalog/tshirts',
    query: { category: 'clothing', subcategory: 'tshirts' },
  },
  pants: {
    subcategory: SUBCATEGORY.pants,
    category: CATEGORY.clothing,
    route: '/catalog/pants',
    query: { category: 'clothing', subcategory: 'pants' },
  },
  roupa: {
    subcategory: SUBCATEGORY.clothing,
    category: CATEGORY.clothing,
    route: '/catalog/roupa',
    query: { category: 'clothing', subcategory: 'clothing' },
  },
  clothing: {
    subcategory: SUBCATEGORY.clothing,
    category: CATEGORY.clothing,
    route: '/catalog/clothing',
    query: { category: 'clothing', subcategory: 'clothing' },
  },
  bundles: {
    subcategory: SUBCATEGORY.bundles,
    category: CATEGORY.collectibles,
    route: '/catalog/bundles',
    query: { category: 'collectibles', subcategory: 'bundles' },
  },
  animations: {
    subcategory: SUBCATEGORY.avataranimations,
    category: CATEGORY.avataranimations,
    route: '/catalog/animations',
    query: { category: 'avataranimations', subcategory: 'avataranimations' },
  },
  animation: {
    subcategory: SUBCATEGORY.avataranimations,
    category: CATEGORY.avataranimations,
    route: '/catalog/animation',
    query: { category: 'avataranimations', subcategory: 'avataranimations' },
  },
  animationpacks: {
    subcategory: SUBCATEGORY.animationbundles,
    category: CATEGORY.avataranimations,
    route: '/catalog/animationpacks',
    query: { category: 'avataranimations', subcategory: 'animationbundles' },
  },
  emotes: {
    subcategory: SUBCATEGORY.emoteanimations,
    category: CATEGORY.avataranimations,
    route: '/catalog/emotes',
    query: { category: 'avataranimations', subcategory: 'emoteanimations' },
  },
  animacoes: {
    subcategory: SUBCATEGORY.avataranimations,
    category: CATEGORY.avataranimations,
    route: '/catalog/animacoes',
    query: { category: 'avataranimations', subcategory: 'avataranimations' },
  },
  neckaccessories: {
    subcategory: SUBCATEGORY.neckaccessories,
    category: CATEGORY.accessories,
    route: '/catalog/neckaccessories',
    query: { category: 'accessories', subcategory: 'neckaccessories' },
  },
  shoulderaccessories: {
    subcategory: SUBCATEGORY.shoulderaccessories,
    category: CATEGORY.accessories,
    route: '/catalog/shoulderaccessories',
    query: { category: 'accessories', subcategory: 'shoulderaccessories' },
  },
  waistaccessories: {
    subcategory: SUBCATEGORY.waistaccessories,
    category: CATEGORY.accessories,
    route: '/catalog/waistaccessories',
    query: { category: 'accessories', subcategory: 'waistaccessories' },
  },
  backaccessories: {
    subcategory: SUBCATEGORY.backaccessories,
    category: CATEGORY.accessories,
    route: '/catalog/backaccessories',
    query: { category: 'accessories', subcategory: 'backaccessories' },
  },
  frontaccessories: {
    subcategory: SUBCATEGORY.frontaccessories,
    category: CATEGORY.accessories,
    route: '/catalog/frontaccessories',
    query: { category: 'accessories', subcategory: 'frontaccessories' },
  },
  faceaccessories: {
    subcategory: SUBCATEGORY.faceaccessories,
    category: CATEGORY.accessories,
    route: '/catalog/faceaccessories',
    query: { category: 'accessories', subcategory: 'faceaccessories' },
  },
  gear: {
    subcategory: SUBCATEGORY.gear,
    category: CATEGORY.gear,
    route: '/catalog/gear',
    query: { category: 'gear', subcategory: 'gear' },
  },
  favoritos: {
    category: CATEGORY.all,
    SortType: SORT_TYPE.favorited,
    route: '/catalog/favoritos',
    query: { SortType: 'favorited' },
  },
  favorites: {
    category: CATEGORY.all,
    SortType: SORT_TYPE.favorited,
    route: '/catalog/favorites',
    query: { SortType: 'favorited' },
  },
};

const CATALOG_UI_SECTIONS = [
  {
    id: 'featured',
    title: 'Destaques',
    subtitle: 'Os itens mais vistos no catálogo',
    type: 'featured',
    icon: 'star',
    route: '/catalog/featured',
    group: 'Destaques',
    order: 1,
    query: { category: 'featured' },
  },
  {
    id: 'roupa',
    title: 'Roupa',
    subtitle: 'Camisas, calças e looks completos',
    type: 'roupa',
    icon: 'tshirt',
    route: '/catalog/roupa',
    group: 'Roupas',
    order: 2,
    query: { category: 'clothing', subcategory: 'clothing' },
  },
  {
    id: 'cabelo',
    title: 'Cabelo',
    subtitle: 'Cortes, chapéus e cabelos especiais',
    type: 'cabelo',
    icon: 'hair',
    route: '/catalog/cabelo',
    group: 'Acessórios',
    order: 3,
    query: { category: 'accessories', subcategory: 'hairaccessories' },
  },
  {
    id: 'acessorios',
    title: 'Acessórios',
    subtitle: 'Brincos, colares, ombreiras e muito mais',
    type: 'acessorios',
    icon: 'accessory',
    route: '/catalog/acessorios',
    group: 'Acessórios',
    order: 4,
    query: { category: 'accessories', subcategory: 'accessories' },
  },
  {
    id: 'animationpacks',
    title: 'Pacotes de Animação',
    subtitle: 'Pacotes de animação e poses',
    type: 'animationpacks',
    icon: 'animation',
    route: '/catalog/animationpacks',
    group: 'Animações',
    order: 5,
    query: { category: 'avataranimations', subcategory: 'animationbundles' },
  },
  {
    id: 'emotes',
    title: 'Emotes',
    subtitle: 'Gestos, danças e interações',
    type: 'emotes',
    icon: 'dance',
    route: '/catalog/emotes',
    group: 'Animações',
    order: 6,
    query: { category: 'avataranimations', subcategory: 'emoteanimations' },
  },
  {
    id: 'animacoes',
    title: 'Animações',
    subtitle: 'Todas as animações do Roblox',
    type: 'animacoes',
    icon: 'motion',
    route: '/catalog/animacoes',
    group: 'Animações',
    order: 7,
    query: { category: 'avataranimations', subcategory: 'avataranimations' },
  },
  {
    id: 'favorites',
    title: 'Favoritos',
    subtitle: 'Itens mais curtidos pela comunidade',
    type: 'favorites',
    icon: 'heart',
    route: '/catalog/favorites',
    group: 'Destaques',
    order: 8,
    query: { SortType: 'favorited' },
  },
];

// SortAggregation (parametro "SortAggregation")
const SORT_AGGREGATION = {
  pastday: 1,
  pastweek: 3,
  pastmonth: 4,
  alltime: 5,
};

// Valores de "Limit" aceitos oficialmente pela API (10, 28 ou 30)
const VALID_LIMITS = [10, 28, 30];

// assetType retornado pela API (para deixar a resposta mais legivel)
const ASSET_TYPE_NAMES = {
  2: 'TShirt',
  8: 'Hat',
  11: 'Shirt',
  12: 'Pants',
  17: 'Head',
  18: 'Face',
  19: 'Gear',
  25: 'Arms',
  26: 'Legs',
  27: 'Torso',
  28: 'RightArm',
  29: 'LeftArm',
  30: 'LeftLeg',
  31: 'RightLeg',
  41: 'HairAccessory',
  42: 'FaceAccessory',
  43: 'NeckAccessory',
  44: 'ShoulderAccessory',
  45: 'FrontAccessory',
  46: 'BackAccessory',
  47: 'WaistAccessory',
  48: 'ClimbAnimation',
  49: 'DeathAnimation',
  50: 'FallAnimation',
  51: 'IdleAnimation',
  52: 'JumpAnimation',
  53: 'RunAnimation',
  54: 'SwimAnimation',
  55: 'WalkAnimation',
  56: 'PoseAnimation',
  61: 'EmoteAnimation',
};

module.exports = {
  CATEGORY,
  SUBCATEGORY,
  CATALOG_TYPE_SHORTCUTS,
  SORT_TYPE,
  SORT_AGGREGATION,
  VALID_LIMITS,
  ASSET_TYPE_NAMES,
  CATALOG_UI_SECTIONS,
  ROBLOX_HOSTS: {
    catalog: 'https://catalog.roblox.com',
    thumbnails: 'https://thumbnails.roblox.com',
  },
};
