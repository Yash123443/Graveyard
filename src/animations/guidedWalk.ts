import { graveLocations, graveYaw } from '../objects/graveStories'

export const GRAVE_STOP_SECONDS = 6.5
export const GUIDED_WALK_SPEED = 3.25

type Point = { x: number; z: number }
type Waypoint = Point & { grave?: number }

function frontOfGrave(grave: number): Waypoint {
  const [x, z] = graveLocations[grave]
  const yaw = graveYaw(grave)
  const setback = 4.2
  return { x: x + Math.sin(yaw) * setback, z: z + Math.cos(yaw) * setback, grave }
}

// Cross the main aisle between plots and approach each headstone from its open side.
export const guidedWalk: readonly Waypoint[] = [
  { x: 0, z: -18 },
  frontOfGrave(0),
  { x: 0, z: -28 },
  frontOfGrave(1),
  { x: 0, z: -39 },
  frontOfGrave(2),
  { x: 0, z: -49 },
  { x: 0, z: -54 },
  { x: 8.7, z: -53 },
  frontOfGrave(3),
  { x: 8.7, z: -53 },
  { x: 0, z: -54 },
  { x: 0, z: -59 },
  { x: -8, z: -60.5 },
  frontOfGrave(4),
  { x: 0, z: -69.8 },
  frontOfGrave(5),
]

export const finalGraveStop: Waypoint = { x: 0, z: -71.8 }

/** Signed shortest turn, including across the back-facing seam. */
export function turnToward(current: number, target: number) {
  const difference = target - current
  return Math.atan2(Math.sin(difference), Math.cos(difference))
}
