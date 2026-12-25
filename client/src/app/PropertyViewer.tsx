import { useEffect, useRef, useState } from "react"
import * as T from "three"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"
import { Minus, Plus, RotateCcw, Maximize, Layers3 } from "lucide-react"
import {buildRooms} from "./interior-model"
import { architecture, lots } from "./architecture"
import { buildFromPlan, buildProperty, type Unit3D } from "./property-model"

function release(group: T.Object3D) {
  group.traverse((node) => {
    if (node instanceof T.Mesh || node instanceof T.LineSegments) {
      node.geometry.dispose()
      if (node instanceof T.InstancedMesh) node.dispose()
      for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
        for (const v of Object.values(mat)) if (v instanceof T.Texture) (v as T.Texture).dispose()
        mat.dispose()
      }
    }
  })
}
type Props = {
  units: Unit3D[]
  selected: Unit3D
  visible: string[]
  interior: boolean
  pick: (id: string) => void
  chosen?:number; onRoom?:(index:number)=>void; furnished?:boolean; tall?:boolean
}
export default function PropertyViewer({ units, selected, visible, interior, pick,chosen=-1,onRoom,furnished=true,tall=false }: Props) {
  const wrap = useRef<HTMLDivElement>(null),
    host = useRef<HTMLDivElement>(null)
  const [cut, setCut] = useState(false),
    [issue, fail] = useState(""),
    [hover, hint] = useState("")
  const actions = useRef<(command: string) => void>(() => {})
  const rooms=interior?selected.interior?.rooms:undefined
  const model = interior&&!rooms?.length ? selected.modelUrl : null
  const mapped = !!selected.footprint?.length
  const [simple, setSimple] = useState(false)
  const towers = !interior && !units.some((u) => /plot|villa|land parcel/i.test(u.kind + " " + u.unitType))
  const detailed = towers && !simple
  const signature = JSON.stringify([
    units.map((u) => [
      u.id,
      u.block,
      u.unitNumber,
      u.status,
      u.level,
      u.kind,
      u.footprint,
      u.unitType,
      u.bedrooms,
    ]),
    rooms,chosen,furnished,tall,detailed,
    selected.id,
    visible,
    interior,
    cut,
    model,
  ])
  const last = useRef<{ mode: string; direction: T.Vector3; zoom: number } | null>(null)
  useEffect(() => {
    const el = host.current!
    fail("")
    hint("")
    let renderer: T.WebGLRenderer
    try {
      renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
    } catch {
      fail("WebGL is unavailable. Use the floor grid or enable hardware acceleration.")
      return
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = T.PCFShadowMap
    const canvas = renderer.domElement
    canvas.setAttribute("aria-label", interior ? "Interactive unit model" : "Interactive site model")
    el.appendChild(canvas)
    const scene = new T.Scene()
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 2000)
    const controls = new OrbitControls(camera, canvas)
    controls.minZoom = 0.45
    controls.maxZoom = 8
    controls.maxPolarAngle = Math.PI * 0.485
    controls.enableDamping = false
    controls.zoomToCursor = true
    const sun = new T.DirectionalLight(0xfff6ea, 2.05)
    sun.castShadow = true
    sun.shadow.mapSize.set(1536, 1536)
    sun.shadow.bias = -0.0004
    scene.add(sun, new T.HemisphereLight(0xf2f7ff, 0xffebd5, 1.88))
    const mode = (mapped ? "plan" : "") + (interior ? "unit" : "project")
    const site = detailed ? architecture(lots(units, mapped), selected, new Set(visible), cut) : null
    const floorplan=rooms?.length?buildRooms(rooms,chosen,furnished,tall):null
    const { group, parts, mesh } =
      floorplan || site ||
      (mapped ? buildFromPlan : buildProperty)(
        interior ? [selected] : units,
        selected,
        interior,
        new Set(visible),
        cut,
      )
    const render = () => renderer.render(scene, camera)
    let span = 1
    const resize = () => {
      const w = el.clientWidth,
        h = el.clientHeight
      if (!w || !h) return
      const aspect = w / h
      const half = (span * 0.5) / Math.min(1, aspect)
      Object.assign(camera, { left: -half * aspect, right: half * aspect, top: half, bottom: -half })
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
      render()
    }
    const position = (restore: boolean) => {
      const previous = restore && last.current?.mode === mode ? last.current : null
      controls.target.set(0, 0, 0)
      camera.position
        .copy(
          previous?.direction ||
            (interior
              ? new T.Vector3(4, 12, 9)
              : detailed
                ? new T.Vector3(5, 4.8, 12)
                : new T.Vector3(5, 5, 10)),
        )
        .normalize()
        .multiplyScalar(span * 2)
      camera.zoom = previous?.zoom || 1
      camera.lookAt(0, 0, 0)
      controls.update()
      resize()
    }
    function fit() {
      scene.add(group)
      const bounds = new T.Box3().setFromObject(group)
      if (bounds.isEmpty()) throw Error()
      group.position.sub(bounds.getCenter(new T.Vector3()))
      const size = bounds.getSize(new T.Vector3())
      span = Math.max(0.1, size.length() * (interior ? 1.04 : detailed ? 0.99 : 1.11))
      sun.position
        .set(-4, 9, 5)
        .normalize()
        .multiplyScalar(span * 2)
      Object.assign(sun.shadow.camera, {
        left: -span,
        right: span,
        top: span,
        bottom: -span,
        near: 0.01,
        far: span * 5,
      })
      sun.shadow.camera.updateProjectionMatrix()
      camera.far = span * 30
      const plane = new T.Mesh(
        new T.PlaneGeometry(span * 6, span * 6),
        new T.ShadowMaterial({ opacity: 0.135 }),
      )
      plane.rotation.x = -Math.PI / 2
      plane.position.y = -size.y / 2 - 0.01
      plane.receiveShadow = true
      scene.add(plane)
      position(true)
    }
    const abort = new AbortController()
    if (model) {
      release(group)
      group.clear()
      const manager = new T.LoadingManager()
      manager.setURLModifier((url) => {
        if (!url.startsWith("blob:") && !url.startsWith("data:")) throw Error()
        return url
      })
      fetch(model, { signal: abort.signal, credentials: "omit", referrerPolicy: "no-referrer" })
        .then(async (r) => {
          if (!r.ok || Number(r.headers.get("content-length")) > 30000000) throw Error()
          const buffer = await r.arrayBuffer()
          if (buffer.byteLength > 30000000 || new DataView(buffer).getUint32(0, true) !== 0x46546c67)
            throw Error()
          const gltf = await new GLTFLoader(manager).parseAsync(buffer, "")
          if (abort.signal.aborted) {
            release(gltf.scene)
            return
          }
          group.add(gltf.scene)
          fit()
        })
        .catch(() => {
          if (!abort.signal.aborted)
            fail("Cannot load this model. Use a self-contained GLB under 30 MB with cross-origin access.")
        })
    } else fit()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    const ray = new T.Raycaster()
    function at(e: PointerEvent) {
      if (interior&&!floorplan) return
      const rect = canvas.getBoundingClientRect()
      ray.setFromCamera(
        new T.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          1 - ((e.clientY - rect.top) / rect.height) * 2,
        ),
        camera,
      )
      if(floorplan){
 const hit=ray.intersectObjects(group.children,true)[0]
 if(hit&&e.type==="pointerup")onRoom?.(hit.object.parent!.userData.room)
 return
 }
      if (site) {
        const hit = ray.intersectObjects(site.shells, false)[0]
        // Broad floor shells keep pointer movement independent of the number of window panes.
        if (e.type === "pointerup") {
          const detail = ray.intersectObject(site.mesh, false)[0]
          if (detail?.instanceId !== undefined && (!hit || detail.distance < hit.distance))
            return site.mesh.userData.owners[detail.instanceId] as Unit3D | undefined
        }
        return hit?.object.userData.unit as Unit3D | undefined
      }
      if (mapped)
        return ray.intersectObjects(group.children, false)[0]?.object.userData.unit as Unit3D | undefined
      const hit = ray.intersectObject(mesh, false)[0]
      if (hit?.instanceId !== undefined) return parts[hit.instanceId].unit
    }
    let start = [0, 0]
    canvas.onpointerdown = (e) => {
      start = [e.clientX, e.clientY]
    }
    canvas.onpointerup = (e) => {
      if (Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 5) return
      const u = at(e)
      if (u) pick(u.id)
    }
    canvas.onpointermove = (e) => {
      if (e.buttons || interior) return
      const u = at(e)
      canvas.style.cursor = u ? "pointer" : "grab"
      hint(u ? [u.block, "#" + u.unitNumber, u.status].join(" · ") : "")
    }
    canvas.onpointerleave = () => hint("")
    controls.addEventListener("change", render)
    actions.current = (command) => {
      if (command === "reset") {
        position(false)
        return
      }
      if (command === "top") {
        camera.position.set(0, 2 * span, 0.0001)
        controls.target.set(0, 0, 0)
        controls.update()
      } else camera.zoom = T.MathUtils.clamp(camera.zoom * (command === "in" ? 1.25 : 0.8), 0.45, 8)
      camera.updateProjectionMatrix()
      render()
    }
    return () => {
      last.current = {
        mode,
        direction: camera.position.clone().sub(controls.target).normalize(),
        zoom: camera.zoom,
      }
      abort.abort()
      observer.disconnect()
      controls.dispose()
      release(scene)
      sun.shadow.dispose()
      renderer.dispose()
      canvas.remove()
    }
  }, [signature])
  return (
    <div className="model" ref={wrap}>
      <div ref={host} className="viewport" />
      <div className="model-caption">
        {hover ||
          (rooms?.length ? (rooms[chosen]?.name||rooms.length+" rooms · select a room"):model
            ? "Linked 3D model"
            : mapped
              ? interior
                ? "Imported footprint · indicative wall height"
                : (detailed ? "Illustrative façade · " : "Plan footprints · ") +
                  units.filter(
                    (u) => u.footprint && visible.includes(u.id) && (!cut || u.level <= selected.level),
                  ).length +
                  " shown · " +
                  units.filter((u) => !u.footprint).length +
                  " unmapped"
              : interior
                ? "Illustrative layout · not to scale"
                : "Schematic site · live availability")}
      </div>
      {issue && <div className="unavailable">{issue}</div>}
      {towers && (
        <button
          type="button"
          className="act model-style"
          aria-pressed={simple}
          onClick={() => setSimple(!simple)}
        >
          {simple ? "Building view" : "Status view"}
        </button>
      )}
      <div className="controls">
        {!interior && (
          <button className="act" aria-pressed={cut} onClick={() => setCut(!cut)}>
            <Layers3 size={16} />
            {cut ? "All floors" : "Cut above " + selected.floor}
          </button>
        )}
        <button className="act" aria-label="Zoom in" onClick={() => actions.current("in")}>
          <Plus size={16} />
        </button>
        <button className="act" aria-label="Zoom out" onClick={() => actions.current("out")}>
          <Minus size={16} />
        </button>
        <button className="act" onClick={() => actions.current("top")}>
          Top
        </button>
        <button className="act" aria-label="Reset camera" onClick={() => actions.current("reset")}>
          <RotateCcw size={16} />
        </button>
        <button
          className="act"
          aria-label="Full screen"
          onClick={() =>
            document.fullscreenElement ? document.exitFullscreen() : wrap.current?.requestFullscreen?.()
          }
        >
          <Maximize size={16} />
        </button>
      </div>
    </div>
  )
}
