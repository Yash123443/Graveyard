import { GATE_Z } from '../objects/CemeteryGate'
import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
import * as THREE from 'three'
import { advanceFinalGraveStory, cameraLimit, seq, smoothstep } from './sequence'
import { CEMETERY_CENTER_Z, CEMETERY_ROAM_RADIUS } from '../objects/CircularCemeteryFence'
import { ritualCameraDistance } from './ritualFraming'
import { groundHeight } from '../objects/Ground'
import { memorialObstacles } from '../objects/CemeteryMemorials'
import { lanternObstacles } from '../objects/LanternAvenue'
import { witchObstacles } from '../objects/WitchCorners'
import { relicObstacles } from '../objects/HarvestRelics'
import { graveLocations } from '../objects/graveStories'
import { finalGraveStop, GRAVE_STOP_SECONDS, GUIDED_WALK_SPEED, guidedWalk, turnToward } from './guidedWalk'

/**
 * The camera is on a rail. Scroll scrubs along it, but the rail is critically
 * damped (so it glides rather than jumps) and capped by the gate: the camera
 * cannot pass the threshold until the leaves have swung clear.
 */
export function CameraRig() {
  const { position, look } = useMemo(
    () => ({
      position: new THREE.CatmullRomCurve3(
        [
          new THREE.Vector3(0, 2.15, 34),
          new THREE.Vector3(0, 2.15, 21),
          new THREE.Vector3(0, 2.15, 10),
          new THREE.Vector3(0, 2.15, -1),
          new THREE.Vector3(0, 2.15, -9),
          new THREE.Vector3(0, 2.15, -22),
          new THREE.Vector3(0, 2.15, -43),
          new THREE.Vector3(0, 2.15, -54),
          new THREE.Vector3(0, 2.15, -65),
          new THREE.Vector3(0, 2.15, -72),
        ],
        false,
        'centripetal',
      ),
      look: new THREE.CatmullRomCurve3(
        [
          new THREE.Vector3(0, 8.4, -8),
          new THREE.Vector3(0, 7.9, -8),
          new THREE.Vector3(0, 6.8, -9),
          new THREE.Vector3(0, 6.0, -12),
          new THREE.Vector3(0, 5.0, -30),
          new THREE.Vector3(0.6, 5.5, -45),
          new THREE.Vector3(0, 4.5, -57),
          new THREE.Vector3(0, 4.4, -74),
          new THREE.Vector3(0, 5.1, -84),
        ],
        false,
        'centripetal',
      ),
    }),
    [],
  )

  // Find the waiting point on the actual curve, safely in front of the gate.
  const gateStop = useMemo(() => {
    let low=0,high=1;const sample=new THREE.Vector3()
    for(let i=0;i<24;i++){const mid=(low+high)/2;position.getPoint(mid,sample);if(sample.z>GATE_Z+3)low=mid;else high=mid}
    return low
  },[position])
  const p = useMemo(() => new THREE.Vector3(), [])
  const l = useMemo(() => new THREE.Vector3(), [])
  const smoothedLook = useMemo(() => new THREE.Vector3(0, 8.4, -8), [])
  const direction = useMemo(() => new THREE.Vector3(), [])
  const railDirection = useMemo(() => new THREE.Vector3(), [])
  const lookTarget = useMemo(() => new THREE.Vector3(), [])
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), [])
  const finalShotPosition = useMemo(() => new THREE.Vector3(0, 3.5, -68.5), [])
  const finalShotLook = useMemo(() => new THREE.Vector3(0, 4.5, -83), [])
  const gateObstacles = useMemo(() => [
    { x: -6.15, z: -8, radius: 1.45 }, { x: 6.15, z: -8, radius: 1.45 },
  ], [])

  useFrame(({ camera, clock }, delta) => {
    const dt = Math.min(delta, 0.05)
    advanceFinalGraveStory(dt)
    const target = seq.exploration.entered ? seq.cam : Math.min(seq.scroll, cameraLimit(), seq.gateOpen < .985 ? gateStop : 1)
    seq.cam += (target - seq.cam) * (1 - Math.exp(-dt * (seq.guided ? 1.12 : 1.6)))
    const t = Math.min(1, Math.max(0, seq.cam - seq.ending.cameraBack * 0.27))
    position.getPoint(t, p)
    look.getPoint(t, l)

    const roam = seq.roam
    // Let the visitor take control as soon as the gate opening gives a safe
    // passage. Waiting for the last few degrees made the controls feel dead.
    if (!seq.exploration.entered && seq.scroll >= 0.5 && seq.cam >= 0.49 && seq.gateOpen >= .985) {
      seq.exploration.entered = true
      // Hand the visitor the exact position and bearing reached by the opening
      // rail. From this point on, the camera has no path to follow.
      roam.x = roam.targetX = p.x
      roam.z = roam.targetZ = p.z
      roam.yaw = roam.targetYaw = Math.atan2(l.x - p.x, -(l.z - p.z))
      roam.pitch = roam.targetPitch = 0
      roam.velocityX = 0
      roam.velocityZ = 0
      roam.entryBlend = 0
      roam.initialized = true
    }
    const roamAllowed = seq.exploration.entered ? 1 : 0
    // The opening rail and free-roam camera intentionally use different
    // height rules. Ease between them after the gate handoff so it never
    // reads as a cut in the opening shot.
    roam.entryBlend = THREE.MathUtils.damp(roam.entryBlend, roamAllowed, 5.5, dt)
    const isClear = (x: number, z: number) => {
      const nearSegment=(ax:number,az:number,bx:number,bz:number)=>{
        const dx=bx-ax,dz=bz-az,t=THREE.MathUtils.clamp(((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz),0,1)
        return Math.hypot(x-ax-t*dx,z-az-t*dz)<.8
      }
      // Solid wings and both moving leaves use the same hinges as the visible gate.
      if(nearSegment(-45,GATE_Z,-5.4,GATE_Z)||nearSegment(5.4,GATE_Z,45,GATE_Z))return false
      for(const dir of [-1,1]){
        const o=seq.gateOpen
        const own=dir===1?o:smoothstep(.04,1,o)*.97+(o>.995?.03:0)
        const angle=own*(dir===1?1.5:1.38)
        if(nearSegment(-dir*5.4,GATE_Z,-dir*5.4+dir*5.25*Math.cos(angle),GATE_Z-5.25*Math.sin(angle)))return false
      }
      // A round collision limit mirrors the iron fence enclosing the grounds.
      return Math.hypot(x, z - CEMETERY_CENTER_Z) < CEMETERY_ROAM_RADIUS - 0.9
        && !seq.exploration.obstacles.some((obstacle) => Math.hypot(x - obstacle.x, z - obstacle.z) < obstacle.radius + 0.72)
        && !gateObstacles.some((obstacle) => Math.hypot(x - obstacle.x, z - obstacle.z) < obstacle.radius + 0.72)
        && !memorialObstacles.some((obstacle) => Math.hypot(x - obstacle.x, z - obstacle.z) < obstacle.radius + 0.72)
        && !lanternObstacles.some((obstacle) => Math.hypot(x - obstacle.x, z - obstacle.z) < obstacle.radius + 0.72)
        && !witchObstacles.some((obstacle) => Math.hypot(x - obstacle.x, z - obstacle.z) < obstacle.radius + 0.72)
        && !relicObstacles.some((obstacle) => Math.hypot(x - obstacle.x, z - obstacle.z) < obstacle.radius + 0.72)
    }
    const touring = seq.guided && !seq.exploration.storyStarted
    if (roamAllowed > 0) {
      const forward = Number(roam.input.forward) - Number(roam.input.back)
      const strafe = Number(roam.input.right) - Number(roam.input.left)
      const turn = Number(roam.input.turnRight) - Number(roam.input.turnLeft)
      const inputLength = Math.hypot(forward, strafe)
      const walkSpeed = 5.4 / Math.max(1, inputLength)
      let wantedX = (forward * Math.sin(roam.yaw) + strafe * Math.cos(roam.yaw)) * walkSpeed
      let wantedZ = (-forward * Math.cos(roam.yaw) + strafe * Math.sin(roam.yaw)) * walkSpeed
      if (touring) {
        const walk = seq.guidedWalk
        const waypoint = guidedWalk[walk.waypoint]
        const target = waypoint ?? finalGraveStop
        const dx = target.x - roam.x
        const dz = target.z - roam.z
        const distance = Math.hypot(dx, dz)
        const isStop = !waypoint || target.grave !== undefined
        const reached = distance < (isStop ? 0.18 : 0.52)
        const heading = distance > 0.01 ? Math.atan2(dx, -dz) : roam.targetYaw
        const grave = target.grave === undefined ? undefined : graveLocations[target.grave]
        const lookAt = grave ?? (!waypoint ? [0, -83] : undefined)
        const focus = lookAt ? smoothstep(4.5, 0.75, distance) : 0
        const facing = lookAt ? Math.atan2(lookAt[0] - roam.x, roam.z - lookAt[1]) : heading
        roam.targetYaw = roam.yaw + turnToward(roam.yaw, heading + turnToward(heading, facing) * focus)
        roam.targetPitch = (grave ? -0.12 : 0.04) * focus

        // Brake over the last few steps and ease back into motion after a reading stop.
        const gain = isStop ? 1.25 : 2.35
        const headingGain = focus > 0 ? 1 : 0.55 + 0.45 * Math.max(0, Math.cos(heading - roam.yaw))
        const speed = reached ? 0 : Math.min(GUIDED_WALK_SPEED, gain * distance) * headingGain
        wantedX = speed * dx / Math.max(distance, 0.01)
        wantedZ = speed * dz / Math.max(distance, 0.01)

        const settled = reached && Math.hypot(roam.velocityX, roam.velocityZ) < 0.08
          && Math.abs(turnToward(roam.yaw, facing)) < 0.035
        walk.atFinalStop = !waypoint && settled
        const canRead = settled && target.grave !== undefined
          && seq.exploration.nearGrave === target.grave && seq.exploration.graveFocus > 0.9
        if (canRead) walk.reading += dt
        if (waypoint && ((!isStop && reached) || walk.reading >= GRAVE_STOP_SECONDS)) {
          walk.waypoint++
          walk.reading = 0
        }
      } else {
        roam.targetYaw += turn * dt * 1.2
      }
      const response = touring ? 5.5 : wantedX || wantedZ ? 13 : 8
      roam.velocityX = THREE.MathUtils.damp(roam.velocityX, wantedX, response, dt)
      roam.velocityZ = THREE.MathUtils.damp(roam.velocityZ, wantedZ, response, dt)
      const nextX = roam.x + roam.velocityX * dt
      const nextZ = roam.z + roam.velocityZ * dt
      if (isClear(nextX, roam.z)) roam.x = nextX
      else roam.velocityX = 0
      if (isClear(roam.x, nextZ)) roam.z = nextZ
      else roam.velocityZ = 0
    } else {
      roam.velocityX = 0
      roam.velocityZ = 0
    }
    const lookResponse = 1 - Math.exp(-dt * (touring ? 2.8 : 5))
    roam.yaw += (roam.targetYaw - roam.yaw) * lookResponse
    roam.pitch += (roam.targetPitch - roam.pitch) * lookResponse

    // during scene 1 the camera creeps forward out of the dark
    const introCreep = (1 - seq.reveal.gate) * 3
    const time = clock.elapsedTime
    const moving = smoothstep(0, 0.06, t)
    // handheld breathing — stronger once the visitor is walking
    const sway = touring ? smoothstep(0.08, 2, Math.hypot(roam.velocityX, roam.velocityZ)) : 1
    const swayX = (Math.sin(time * 0.37) * 0.05 + Math.sin(time * 1.1) * 0.012 * moving) * sway
    const swayY = (Math.sin(time * 0.53 + 1) * 0.035 + Math.sin(time * 1.9) * 0.01 * moving) * sway

    const freeX = THREE.MathUtils.lerp(roam.x, 0, seq.ending.cameraBack)
    const freeZ = THREE.MathUtils.lerp(roam.z, 34, seq.ending.cameraBack)
    const eyeHeight = groundHeight(roam.x, roam.z) + 1.72
    const handoff = roam.entryBlend
    camera.position.set(
      THREE.MathUtils.lerp(p.x + seq.pointer.x * 0.15, freeX, handoff) + swayX,
      THREE.MathUtils.lerp(2.15 + seq.pointer.y * 0.08, eyeHeight, handoff) + swayY,
      THREE.MathUtils.lerp(p.z + introCreep, freeZ, handoff),
    )

    l.y = THREE.MathUtils.lerp(l.y, 2.15, smoothstep(0.2, 0.4, t))
    smoothedLook.lerp(l, 1 - Math.exp(-dt * 3))
    railDirection.subVectors(smoothedLook, camera.position).normalize()
    if (roamAllowed) {
      direction.set(Math.sin(roam.yaw) * Math.cos(roam.pitch), Math.sin(roam.pitch), -Math.cos(roam.yaw) * Math.cos(roam.pitch))
      if (seq.ending.cameraBack > 0) {
        l.set(0, 4.5, 20).sub(camera.position).normalize()
        direction.lerp(l, seq.ending.cameraBack).normalize()
      }
    }
    else direction.copy(railDirection).applyAxisAngle(up, roam.yaw * roamAllowed)
    if (handoff < 1) direction.lerp(railDirection, 1 - handoff).normalize()
    // Ordinary graves never redirect the visitor. The central grave alone
    // takes over once its dedicated apparition sequence has begun.
    const storyShot = smoothstep(0.01, 0.1, seq.exploration.storyProgress) * (1 - seq.ending.cameraBack)
    finalShotPosition.z = -83 + ritualCameraDistance((camera as THREE.PerspectiveCamera).aspect)
    if (storyShot > 0) camera.position.lerp(finalShotPosition, storyShot)
    lookTarget.copy(camera.position).add(direction)
    if (storyShot > 0) lookTarget.lerp(finalShotLook, storyShot)
    const pointerInfluence = touring ? 0 : 1
    camera.lookAt(lookTarget.x + seq.pointer.x * 0.32 * pointerInfluence, lookTarget.y + seq.pointer.y * 0.18 * pointerInfluence, lookTarget.z)

    const cam = camera as THREE.PerspectiveCamera
    const fov = 46 + smoothstep(0.5, 0.75, t) * 7 // subtle widening as we pass through
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }
  })

  return null
}
