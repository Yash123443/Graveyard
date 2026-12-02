import { useEffect, useRef } from 'react'

/** A still landscape keeps the research desk lightweight after leaving the 3D scene. */
export default function CemeteryBackdrop() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const g = ref.current?.getContext('2d')
    if (!g) return
    const w = 1440, h = 380
    let seed = 37
    const random = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296)
    const sky = g.createLinearGradient(0, 0, 0, h)
    sky.addColorStop(0, '#0a1420')
    sky.addColorStop(.68, '#405466')
    sky.addColorStop(1, '#14202b')
    g.fillStyle = sky
    g.fillRect(0, 0, w, h)
    for (let i = 0; i < 230; i++) {
      g.fillStyle = 'rgba(221,232,230,' + random() * .47 + ')'
      g.fillRect(random() * w, random() * h * .72, 1.3, 1)
    }
    const mx = 1025, my = 115, radius = 57
    const halo = g.createRadialGradient(mx,my,35,mx,my,170)
    halo.addColorStop(0,'#cadbe79a')
    halo.addColorStop(1,'#a3c5db00')
    g.fillStyle = halo
    g.fillRect(mx-170,my-170,340,340)
    g.save()
    g.beginPath()
    g.arc(mx,my,radius,0,Math.PI*2)
    g.clip()
    g.fillStyle = '#d4dedc'
    g.fillRect(mx-radius,my-radius,radius*2,radius*2)
    for (let i=0;i<1300;i++) {
      const x=mx+(random()-.5)*radius*2, y=my+(random()-.5)*radius*2
      const size=1+random()**5*11
      g.fillStyle='rgba(63,86,99,'+(random()*.13)+')'
      g.beginPath()
      g.ellipse(x,y,size,size*.7,random()*3,0,Math.PI*2)
      g.fill()
    }
    g.restore()
    for(let layer=0;layer<3;layer++){
      const height=232+layer*45
      g.fillStyle=['#283a48','#1b2b37','#101c25'][layer]
      g.beginPath()
      g.moveTo(0,h)
      for(let x=0;x<=w;x+=3){
        g.lineTo(x,height+12*Math.sin(x/139+layer)+5*Math.sin(x/34)-random()*7)
      }
      g.lineTo(w,h)
      g.fill()
    }
    // Pointed wrought-iron gate; the bars follow the curve of the arch.
    g.strokeStyle=g.fillStyle='#0d1720'
    g.lineWidth=2.5
    for(let x=840;x<1250;x+=10){
      const y=235-36*Math.sin((x-840)/410*Math.PI)
      g.beginPath()
      g.moveTo(x,323); g.lineTo(x,y); g.stroke()
      g.beginPath()
      g.moveTo(x,y-5); g.lineTo(x-2.6,y+3); g.lineTo(x+2.6,y+3); g.fill()
    }
    for(const dy of [0,8,55]){
      g.beginPath()
      for(let x=840;x<=1250;x+=2)g.lineTo(x,243+dy-36*Math.sin((x-840)/410*Math.PI))
      g.stroke()
    }
    function branch(ctx: CanvasRenderingContext2D,x:number,y:number,length:number,angle:number,width:number,depth:number) {
      const bend=(random()-.5)*.48
      const ex=x+Math.cos(angle+bend)*length, ey=y+Math.sin(angle+bend)*length
      ctx.strokeStyle='#09131b'; ctx.lineWidth=width; ctx.lineCap='round'
      ctx.beginPath(); ctx.moveTo(x,y)
      ctx.quadraticCurveTo(x+Math.cos(angle)*length*.64,y+Math.sin(angle)*length*.64,ex,ey); ctx.stroke()
      if(depth>0){
        branch(ctx,ex,ey,length*(.64+random()*.12),angle+bend-.22-random()*.55,width*.63,depth-1)
        branch(ctx,ex,ey,length*(.66+random()*.13),angle+bend+.15+random()*.59,width*.60,depth-1)
      }
    }
    branch(g,1330,365,112,-1.8,32,7)
    branch(g,116,365,95,-1.46,24,6)
    for(let i=0;i<38;i++){
      const x=random()*w, y=313+random()*43, size=7+random()*19
      g.save(); g.translate(x,y); g.rotate((random()-.5)*.23)
      g.fillStyle='#0b151d'
      g.beginPath(); g.arc(0,-size*.7,size*.32,Math.PI,0)
      g.lineTo(size*.32,2); g.lineTo(-size*.32,2); g.fill(); g.restore()
    }
    const fade=g.createLinearGradient(0,285,0,h)
    fade.addColorStop(0,'#09111700'); fade.addColorStop(1,'#091117')
    g.fillStyle=fade; g.fillRect(0,285,w,95)
  }, [])
  return <canvas ref={ref} width={1440} height={380} className="ws-landscape" aria-hidden="true" />
}
