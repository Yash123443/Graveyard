import { Vector3 } from 'three'
// Updated from the animated held props so spell emission follows every sway.
export const soulSpellOrigins = [new Vector3(-4,2.29,-79.58),new Vector3(1.95,2.22,-79.75),new Vector3(-1.06,6.71,-83.72)]
export const soulSpellColors = ['#70ddf3', '#ffa344', '#d591ff'] as const
// Allows the existing light over the burial bed to catch each arriving spell.
export const soulImpactStrength = new Float32Array(soulSpellOrigins.length)
