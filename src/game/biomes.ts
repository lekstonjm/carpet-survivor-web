import * as THREE from 'three';

/**
 * Biomes: le monde se transforme après chaque boss. Désert (ver), Mer (pieuvre), puis Montagne et Volcan à venir.
 * Chaque biome fixe les couleurs du sol, du ciel (calme et en colère), de la poussière, et le niveau de la mer.
 */
export interface Biome {
  id: string;
  name: string;
  /** Niveau de la mer (uu), ou null s'il n'y a pas d'eau */
  seaLevel: number | null;
  sandLow: THREE.Color;
  sandHigh: THREE.Color;
  wound: THREE.Color;
  woundDeep: THREE.Color;
  /** Sol noyé (fond marin) et sol au ras de l'eau */
  seabed: THREE.Color;
  shore: THREE.Color;
  /** Poussière / écume quand un rocher s'arrache */
  dust: [number, number, number];
  horizon: THREE.Color;
  zenith: THREE.Color;
  angryHorizon: THREE.Color;
  angryZenith: THREE.Color;
}

export const BIOMES: Biome[] = [
  {
    id: 'desert',
    name: 'Le Désert',
    seaLevel: null,
    sandLow: new THREE.Color(0xb98a4e),
    sandHigh: new THREE.Color(0xf0cf8e),
    wound: new THREE.Color(0xb0703f),
    woundDeep: new THREE.Color(0x7d4526),
    seabed: new THREE.Color(0x8a7a58),
    shore: new THREE.Color(0xc9a86a),
    dust: [0.85, 0.62, 0.35],
    horizon: new THREE.Color(0xf2d9a8),
    zenith: new THREE.Color(0x5aa7e0),
    angryHorizon: new THREE.Color(0xe08a62),
    angryZenith: new THREE.Color(0x7a3c62),
  },
  {
    id: 'sea',
    name: 'La Mer',
    // Les creux sont noyés: ne restent que les hauteurs, en îles
    seaLevel: 380,
    sandLow: new THREE.Color(0xc9b27a),
    sandHigh: new THREE.Color(0xeee0b0),
    wound: new THREE.Color(0x8f7a5a),
    woundDeep: new THREE.Color(0x5f5040),
    seabed: new THREE.Color(0x5f8a86),
    shore: new THREE.Color(0xa8946a),
    dust: [0.85, 0.95, 1.0],
    horizon: new THREE.Color(0xcfe6e8),
    zenith: new THREE.Color(0x3f8fc8),
    angryHorizon: new THREE.Color(0x9ab0b8),
    angryZenith: new THREE.Color(0x34506e),
  },
];

/** Couleur de la mer (eau peu profonde, eau profonde) */
export const WATER_SHALLOW = new THREE.Color(0x3fa7b8);
export const WATER_DEEP = new THREE.Color(0x1c5a78);

/** Les quatre chapitres du jeu (un biome et son boss chacun); seuls les biomes déjà définis sont jouables */
export const CHAPTERS = [
  { name: 'Le Désert', boss: 'Ver des profondeurs' },
  { name: 'La Mer', boss: 'Pieuvre des abysses' },
  { name: 'La Montagne', boss: 'Bigfoot (à venir)' },
  { name: 'Le Volcan', boss: 'Dragon (à venir)' },
];
