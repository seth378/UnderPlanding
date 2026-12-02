import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as pdfjsLib from 'pdfjs-dist';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Layers,
  Plus,
  Scissors,
  Trash2,
} from 'lucide-react';
import {
  Measurement,
  PageInfo,
  ProcessDef,
  Region,
  ScaleZone,
  SectionAttachment,
} from '../types/project';
import {
  SCALE_PRESETS,
  computeMeasurementDerived,
  getScalePreset,
  resolveScaleForPoints,
} from '../utils/scales';
import { renderPdfPageToCanvas } from '../utils/pdfService';

interface Isometric3DViewProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy | null;
  pages: PageInfo[];
  scaleZones: ScaleZone[];
  processes: ProcessDef[];
  regions: Region[];
  measurements: Measurement[];
  sectionAttachments: SectionAttachment[];
  onToggleProcessVisibility: (processId: string) => void;
  onAddSectionAttachment: (att: Omit<SectionAttachment, 'id'>) => void;
  onDeleteSectionAttachment: (id: string) => void;
  onStartDrawSectionCutOnPlan: (floorPlanPageId: string) => void;
}

interface InspectableItem {
  kind: 'measurement' | 'section';
  title: string;
  subtitle: string;
  metrics: string;
  notes?: string;
  color: string;
}

function createProceduralHatchTexture(colorHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = colorHex;
  ctx.globalAlpha = 0.25;
  ctx.fillRect(0, 0, 64, 64);
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 2;
  for (let i = -64; i < 128; i += 12) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 64, 64);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  return tex;
}

function createProceduralTileGridTexture(
  colorHex: string,
  tileWIn: number,
  tileHIn: number,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = colorHex;
  ctx.globalAlpha = 0.18;
  ctx.fillRect(0, 0, 128, 128);
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(1, 1, 126, 126);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  const repeatX = Math.max(1, 12 / Math.max(tileWIn, 6));
  const repeatY = Math.max(1, 12 / Math.max(tileHIn, 6));
  tex.repeat.set(repeatX * 6, repeatY * 6);
  return tex;
}

export const Isometric3DView: React.FC<Isometric3DViewProps> = ({
  pdfDoc,
  pages,
  scaleZones,
  processes,
  regions,
  measurements,
  sectionAttachments,
  onToggleProcessVisibility,
  onAddSectionAttachment,
  onDeleteSectionAttachment,
  onStartDrawSectionCutOnPlan,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);

  const defaultFloorPlan =
    pages.find((p) => p.role === 'floorplan') ?? pages[0];
  const [floorPlanPageId, setFloorPlanPageId] = useState<string>(
    defaultFloorPlan?.id ?? '',
  );
  const [explodeFactor, setExplodeFactor] = useState(0);
  const [sectionOpacity, setSectionOpacity] = useState(0.92);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [dockTab, setDockTab] = useState<'view' | 'processes' | 'sections'>('view');
  const [inspected, setInspected] = useState<InspectableItem | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Quick attach section form
  const [showAttachForm, setShowAttachForm] = useState(false);
  const [newSecPageId, setNewSecPageId] = useState(
    pages.find((p) => p.role === 'section')?.id ?? pages[1]?.id ?? pages[0]?.id ?? '',
  );
  const [newSecLabel, setNewSecLabel] = useState('Perpendicular Section');
  const [newSecScaleId, setNewSecScaleId] = useState('imp-1-4');

  // Camera transition target ref
  const cameraPresetRef = useRef<{
    pos: THREE.Vector3;
    target: THREE.Vector3;
    active: boolean;
  }>({
    pos: new THREE.Vector3(28, 24, 28),
    target: new THREE.Vector3(0, 2, 0),
    active: false,
  });

  // Mutable Three.js handles
  const threeRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    contentGroup: THREE.Group;
    clickables: THREE.Object3D[];
    requestRender: () => void;
    explodeCurrent: number;
    explodeTarget: number;
    layerRefs: Array<{ obj: THREE.Object3D; baseY: number; level: number }>;
  } | null>(null);

  const floorPage = useMemo(
    () => pages.find((p) => p.id === floorPlanPageId) ?? pages[0],
    [pages, floorPlanPageId],
  );

  // Sync explode target smoothly
  useEffect(() => {
    if (threeRef.current) {
      threeRef.current.explodeTarget = explodeFactor;
      threeRef.current.requestRender();
    }
  }, [explodeFactor]);

  // 1. Initialize WebGLRenderer & Scene ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL is unavailable in this browser environment.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 600);

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('3D WebGL context was interrupted.');
    };
    const onContextRestored = () => setWebglError(null);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xeef2f6);
    scene.fog = new THREE.Fog(0xeef2f6, 95, 220);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      40,
      (container.clientWidth || 800) / (container.clientHeight || 600),
      0.1,
      400,
    );
    camera.position.set(34, 28, 34);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.minDistance = 8;
    controls.maxDistance = 140;
    controls.target.set(0, 2, 0);

    // 3-Point Studio Lighting Rig
    const hemi = new THREE.HemisphereLight(0xf8fafc, 0xcbd5e1, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.45);
    keyLight.position.set(35, 55, 25);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -45;
    keyLight.shadow.camera.right = 45;
    keyLight.shadow.camera.top = 45;
    keyLight.shadow.camera.bottom = -45;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.55);
    rimLight.position.set(-30, 22, -35);
    scene.add(rimLight);

    // Ground architectural grid
    const grid = new THREE.GridHelper(120, 60, 0x94a3b8, 0xdbe2ea);
    grid.position.y = -0.04;
    scene.add(grid);

    const contentGroup = new THREE.Group();
    scene.add(contentGroup);

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        renderDirty = false;
        const delta = Math.min(clock.getDelta(), 0.1);
        let needsAnother = false;

        // Smooth camera preset damping
        if (cameraPresetRef.current.active) {
          const t = 1 - Math.exp(-8 * delta);
          camera.position.lerp(cameraPresetRef.current.pos, t);
          controls.target.lerp(cameraPresetRef.current.target, t);
          if (
            camera.position.distanceTo(cameraPresetRef.current.pos) < 0.08 &&
            controls.target.distanceTo(cameraPresetRef.current.target) < 0.08
          ) {
            cameraPresetRef.current.active = false;
          } else {
            needsAnother = true;
          }
        }

        // Smooth vertical explode damping
        if (threeRef.current) {
          const ref = threeRef.current;
          if (Math.abs(ref.explodeCurrent - ref.explodeTarget) > 0.005) {
            ref.explodeCurrent = THREE.MathUtils.damp(
              ref.explodeCurrent,
              ref.explodeTarget,
              7,
              delta,
            );
            ref.layerRefs.forEach((item) => {
              item.obj.position.y = item.baseY + item.level * ref.explodeCurrent * 6;
            });
            needsAnother = true;
          }
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || needsAnother) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    controls.addEventListener('start', () => {
      cameraPresetRef.current.active = false;
    });
    controls.addEventListener('change', requestRender);

    // Raycasting on click
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      if (!threeRef.current) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(threeRef.current.clickables, false);
      if (hits.length > 0) {
        const info = hits[0].object.userData.inspect as InspectableItem | undefined;
        if (info) setInspected(info);
      } else {
        setInspected(null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 800;
      const h = container.clientHeight || 600;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    threeRef.current = {
      scene,
      camera,
      renderer,
      controls,
      contentGroup,
      clickables: [],
      requestRender,
      explodeCurrent: 0,
      explodeTarget: explodeFactor,
      layerRefs: [],
    };

    requestRender();

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      renderer.dispose();
      threeRef.current = null;
    };
  }, []);

  // 2. Rebuild 3D Floor Plan, Perpendicular Sections & Extruded Processes whenever data changes
  useEffect(() => {
    const engine = threeRef.current;
    if (!engine || !pdfDoc || !floorPage) return;

    let cancelled = false;

    const rebuildScene = async () => {
      // Clear & dispose previous group children
      engine.contentGroup.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const m = child as THREE.Mesh;
          m.geometry.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach((mat) => {
            const std = mat as THREE.MeshStandardMaterial;
            std.map?.dispose();
            std.dispose();
          });
        }
      });
      engine.contentGroup.clear();
      engine.clickables = [];
      engine.layerRefs = [];

      const scaleInfo = resolveScaleForPoints(floorPage, scaleZones, [
        { x: floorPage.widthPt / 2, y: floorPage.heightPt / 2 },
      ]);
      const feetPerPt = scaleInfo.feetPerPt;
      const planWidthFt = floorPage.widthPt * feetPerPt;
      const planHeightFt = floorPage.heightPt * feetPerPt;

      // Helper: Convert top-left PDF point to centered 3D XZ coordinates (1 unit = 1 ft)
      const ptToWorldXZ = (xPt: number, yPt: number): [number, number] => [
        (xPt - floorPage.widthPt / 2) * feetPerPt,
        (yPt - floorPage.heightPt / 2) * feetPerPt,
      ];

      // A. Floor Plan Base Plane
      const planCanvas = await renderPdfPageToCanvas(pdfDoc, floorPage.pageNumber, 2.0);
      if (cancelled) return;
      const planTex = new THREE.CanvasTexture(planCanvas);
      planTex.colorSpace = THREE.SRGBColorSpace;
      planTex.anisotropy = engine.renderer.capabilities.getMaxAnisotropy();

      const planGroup = new THREE.Group();
      const slabGeo = new THREE.BoxGeometry(planWidthFt, 0.25, planHeightFt);
      const slabMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.85,
        metalness: 0.05,
      });
      const slabMesh = new THREE.Mesh(slabGeo, slabMat);
      slabMesh.position.y = -0.14;
      slabMesh.receiveShadow = true;
      planGroup.add(slabMesh);

      const topPlaneGeo = new THREE.PlaneGeometry(planWidthFt, planHeightFt);
      const topPlaneMat = new THREE.MeshStandardMaterial({
        map: planTex,
        roughness: 0.72,
        metalness: 0.0,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const topPlane = new THREE.Mesh(topPlaneGeo, topPlaneMat);
      topPlane.rotation.x = -Math.PI / 2;
      topPlane.position.y = 0.01;
      topPlane.receiveShadow = true;
      planGroup.add(topPlane);

      engine.contentGroup.add(planGroup);
      engine.layerRefs.push({ obj: planGroup, baseY: 0, level: 0 });

      // B. Perpendicular Attached Sections (Requirement 6)
      const floorSections = sectionAttachments.filter(
        (s) => s.floorPlanPageId === floorPage.id,
      );
      for (const sec of floorSections) {
        const secPage = pages.find((p) => p.id === sec.sectionPageId);
        if (!secPage) continue;

        const secCanvasFull = await renderPdfPageToCanvas(pdfDoc, secPage.pageNumber, 2.0);
        if (cancelled) return;

        // Crop section canvas if sectionCrop is defined
        let finalCanvas = secCanvasFull;
        let cropWidthPt = secPage.widthPt;
        let cropHeightPt = secPage.heightPt;
        if (sec.sectionCrop) {
          const sx = Math.max(0, (sec.sectionCrop.x / secPage.widthPt) * secCanvasFull.width);
          const sy = Math.max(0, (sec.sectionCrop.y / secPage.heightPt) * secCanvasFull.height);
          const sw = Math.min(
            secCanvasFull.width - sx,
            (sec.sectionCrop.width / secPage.widthPt) * secCanvasFull.width,
          );
          const sh = Math.min(
            secCanvasFull.height - sy,
            (sec.sectionCrop.height / secPage.heightPt) * secCanvasFull.height,
          );
          if (sw > 16 && sh > 16) {
            const cropped = document.createElement('canvas');
            cropped.width = Math.floor(sw);
            cropped.height = Math.floor(sh);
            const cctx = cropped.getContext('2d');
            if (cctx) {
              cctx.drawImage(secCanvasFull, sx, sy, sw, sh, 0, 0, cropped.width, cropped.height);
              finalCanvas = cropped;
              cropWidthPt = sec.sectionCrop.width;
              cropHeightPt = sec.sectionCrop.height;
            }
          }
        }

        const secTex = new THREE.CanvasTexture(finalCanvas);
        secTex.colorSpace = THREE.SRGBColorSpace;
        secTex.anisotropy = engine.renderer.capabilities.getMaxAnisotropy();

        const secPreset = getScalePreset(sec.scaleId ?? secPage.defaultScaleId);
        const secFeetPerPt = secPreset.feetPerPdfPt;
        const secRealWidthFt = cropWidthPt * secFeetPerPt;
        const secRealHeightFt = cropHeightPt * secFeetPerPt;

        const [x1, z1] = ptToWorldXZ(sec.cutLineStart.x, sec.cutLineStart.y);
        const [x2, z2] = ptToWorldXZ(sec.cutLineEnd.x, sec.cutLineEnd.y);
        const cx = (x1 + x2) / 2;
        const cz = (z1 + z2) / 2;
        const angle = Math.atan2(z2 - z1, x2 - x1);

        const secGroup = new THREE.Group();
        secGroup.position.set(cx, sec.baseElevationFt, cz);
        secGroup.rotation.y = -angle + (sec.flipDirection ? Math.PI : 0);

        // Main vertical section sheet plane (standing perpendicular to floor plan)
        const secPlaneGeo = new THREE.PlaneGeometry(secRealWidthFt, secRealHeightFt);
        const secPlaneMat = new THREE.MeshStandardMaterial({
          map: secTex,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: sectionOpacity,
          roughness: 0.65,
        });
        const secMesh = new THREE.Mesh(secPlaneGeo, secPlaneMat);
        secMesh.position.y = secRealHeightFt / 2;
        secMesh.userData.inspect = {
          kind: 'section',
          title: sec.label,
          subtitle: `Attached from ${secPage.label} (${secPreset.label})`,
          metrics: `${secRealWidthFt.toFixed(1)}' W × ${secRealHeightFt.toFixed(1)}' H`,
          color: '#7C3AED',
        } satisfies InspectableItem;
        engine.clickables.push(secMesh);
        secGroup.add(secMesh);

        // Architectural aluminum rail frame along base & edges (composite 3+ part look)
        const railGeo = new THREE.BoxGeometry(secRealWidthFt + 0.3, 0.22, 0.28);
        const railMat = new THREE.MeshStandardMaterial({
          color: 0x6d28d9,
          metalness: 0.45,
          roughness: 0.3,
        });
        const baseRail = new THREE.Mesh(railGeo, railMat);
        baseRail.position.y = 0.11;
        secGroup.add(baseRail);

        const topRail = new THREE.Mesh(
          new THREE.BoxGeometry(secRealWidthFt + 0.3, 0.14, 0.18),
          railMat,
        );
        topRail.position.y = secRealHeightFt + 0.07;
        secGroup.add(topRail);

        engine.contentGroup.add(secGroup);
        engine.layerRefs.push({ obj: secGroup, baseY: sec.baseElevationFt, level: 1 });
      }

      // C. Display Processes in 3D (Requirement 6.1)
      const floorMeasurements = measurements.filter((m) => m.pageId === floorPage.id);
      for (const m of floorMeasurements) {
        const proc = processes.find((p) => p.id === m.processId);
        if (!proc || !proc.visible) continue;
        const reg = regions.find((r) => r.id === m.regionId);
        const derived = computeMeasurementDerived(m, floorPage, scaleZones);
        const colorNum = new THREE.Color(proc.color);

        const inspectInfo: InspectableItem = {
          kind: 'measurement',
          title: proc.name,
          subtitle: reg ? `Region: ${reg.name}` : 'Unassigned Region',
          metrics:
            m.type === 'length'
              ? `${derived.lengthFt.toFixed(1)} LF${
                  derived.wallAreaSqFt > 0 ? ` · Wall: ${derived.wallAreaSqFt.toFixed(0)} SF` : ''
                }${
                  derived.backerAreaSqFt > 0
                    ? ` · Backer: ${derived.backerAreaSqFt.toFixed(0)} SF`
                    : ''
                }`
              : `${derived.areaSqFt.toFixed(1)} SF${
                  derived.tileCount > 0 ? ` · ${derived.tileCount} tiles` : ''
                }`,
          notes: m.notes || undefined,
          color: proc.color,
        };

        if (m.type === 'length') {
          const wallH = m.specs.wallHeightFt ?? 8;
          const backerH = m.specs.backerHeightFt ?? 0;

          const measGroup = new THREE.Group();
          for (let i = 1; i < m.points.length; i++) {
            const [ax, az] = ptToWorldXZ(m.points[i - 1].x, m.points[i - 1].y);
            const [bx, bz] = ptToWorldXZ(m.points[i].x, m.points[i].y);
            const segLen = Math.hypot(bx - ax, bz - az);
            if (segLen < 0.05) continue;
            const segAngle = Math.atan2(bz - az, bx - ax);

            // Full Wall Height Extrusion
            const wallGeo = new THREE.BoxGeometry(segLen, wallH, 0.35);
            const wallMat = new THREE.MeshStandardMaterial({
              color: colorNum,
              transparent: true,
              opacity: 0.48,
              roughness: 0.45,
              metalness: 0.1,
            });
            const wallMesh = new THREE.Mesh(wallGeo, wallMat);
            wallMesh.position.set((ax + bx) / 2, wallH / 2 + 0.02, (az + bz) / 2);
            wallMesh.rotation.y = -segAngle;
            wallMesh.castShadow = true;
            wallMesh.userData.inspect = inspectInfo;
            engine.clickables.push(wallMesh);
            measGroup.add(wallMesh);

            // Top edge cap highlight
            const capGeo = new THREE.BoxGeometry(segLen, 0.12, 0.42);
            const capMat = new THREE.MeshStandardMaterial({
              color: colorNum,
              roughness: 0.3,
              metalness: 0.25,
            });
            const capMesh = new THREE.Mesh(capGeo, capMat);
            capMesh.position.set((ax + bx) / 2, wallH + 0.06, (az + bz) / 2);
            capMesh.rotation.y = -segAngle;
            measGroup.add(capMesh);

            // Tile Backer Lower Coverage Band (if specified, e.g. 6'-0")
            if (backerH > 0) {
              const clampedH = Math.min(backerH, wallH);
              const hatchTex = createProceduralHatchTexture(proc.color);
              const backerGeo = new THREE.BoxGeometry(segLen, clampedH, 0.46);
              const backerMat = new THREE.MeshStandardMaterial({
                map: hatchTex,
                color: 0xffffff,
                transparent: true,
                opacity: 0.85,
                roughness: 0.55,
              });
              const backerMesh = new THREE.Mesh(backerGeo, backerMat);
              backerMesh.position.set((ax + bx) / 2, clampedH / 2 + 0.02, (az + bz) / 2);
              backerMesh.rotation.y = -segAngle;
              backerMesh.userData.inspect = inspectInfo;
              engine.clickables.push(backerMesh);
              measGroup.add(backerMesh);
            }
          }
          engine.contentGroup.add(measGroup);
          engine.layerRefs.push({ obj: measGroup, baseY: 0, level: 0.6 });
        } else if (m.type === 'area' && m.points.length >= 3) {
          // Area Extrusion (e.g. Ceiling Plane at ceilingElevationFt or Floor Slab at 0.08)
          const elev = m.specs.ceilingElevationFt ?? 0.06;
          const shape = new THREE.Shape();
          const ptsXZ = m.points.map((p) => ptToWorldXZ(p.x, p.y));
          shape.moveTo(ptsXZ[0][0], -ptsXZ[0][1]);
          for (let i = 1; i < ptsXZ.length; i++) {
            shape.lineTo(ptsXZ[i][0], -ptsXZ[i][1]);
          }
          shape.closePath();

          const geo = new THREE.ShapeGeometry(shape);
          // Rotate X -90deg puts shape onto XZ plane
          geo.rotateX(-Math.PI / 2);

          const hasTiles =
            (m.specs.tileWidthIn ?? 0) > 0 && (m.specs.tileHeightIn ?? 0) > 0;
          const areaTex = hasTiles
            ? createProceduralTileGridTexture(
                proc.color,
                m.specs.tileWidthIn!,
                m.specs.tileHeightIn!,
              )
            : null;

          const mat = new THREE.MeshStandardMaterial({
            color: areaTex ? 0xffffff : colorNum,
            map: areaTex,
            transparent: true,
            opacity: hasTiles ? 0.82 : 0.42,
            side: THREE.DoubleSide,
            roughness: 0.6,
          });
          const areaMesh = new THREE.Mesh(geo, mat);
          areaMesh.position.y = elev;
          areaMesh.userData.inspect = inspectInfo;
          engine.clickables.push(areaMesh);

          const areaGroup = new THREE.Group();
          areaGroup.add(areaMesh);
          engine.contentGroup.add(areaGroup);
          engine.layerRefs.push({
            obj: areaGroup,
            baseY: 0,
            level: elev > 1 ? 1.3 : 0.25,
          });
        }
      }

      engine.requestRender();
    };

    rebuildScene();

    return () => {
      cancelled = true;
    };
  }, [
    pdfDoc,
    floorPage,
    pages,
    scaleZones,
    processes,
    regions,
    measurements,
    sectionAttachments,
    sectionOpacity,
  ]);

  const setCameraPreset = (preset: 'iso-ne' | 'iso-nw' | 'top' | 'elev') => {
    if (!threeRef.current) return;
    if (preset === 'iso-ne') {
      cameraPresetRef.current.pos.set(34, 28, 34);
      cameraPresetRef.current.target.set(0, 3, 0);
    } else if (preset === 'iso-nw') {
      cameraPresetRef.current.pos.set(-34, 28, 34);
      cameraPresetRef.current.target.set(0, 3, 0);
    } else if (preset === 'top') {
      cameraPresetRef.current.pos.set(0, 56, 0.1);
      cameraPresetRef.current.target.set(0, 0, 0);
    } else {
      cameraPresetRef.current.pos.set(0, 8, 44);
      cameraPresetRef.current.target.set(0, 5, 0);
    }
    cameraPresetRef.current.active = true;
    threeRef.current.requestRender();
  };

  return (
    <div className="relative flex-1 h-full w-full overflow-hidden bg-slate-100">
      {/* Isolated WebGL Mount Container */}
      <div ref={mountRef} className="w-full h-full" />

      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-100 text-slate-700 text-sm">
          {webglError}
        </div>
      )}

      {/* Minimal Top-Left Context Header */}
      <div className="absolute top-4 left-4 z-10 bg-white/95 border border-slate-200 rounded-lg px-3.5 py-2.5 shadow-sm max-w-xs">
        <div className="text-xs font-semibold text-slate-900">
          3D Isometric Assembly — {floorPage?.label ?? 'Floor Plan'}
        </div>
        <div className="text-[11px] text-slate-500 mt-0.5">
          Drag to orbit · Scroll to zoom · Click walls, ceilings, or perpendicular sections to inspect
        </div>
      </div>

      {/* Selected 3D Object Inspector (Top-Right only when an object is clicked) */}
      {inspected && (
        <div className="absolute top-4 right-4 z-10 w-72 bg-white/95 border border-slate-200 rounded-lg p-3.5 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: inspected.color }}
              />
              <h4 className="text-xs font-semibold text-slate-900 truncate">
                {inspected.title}
              </h4>
            </div>
            <button
              type="button"
              onClick={() => setInspected(null)}
              className="text-xs text-slate-400 hover:text-slate-700"
            >
              Close
            </button>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">{inspected.subtitle}</div>
          <div className="mt-2 text-xs font-mono tabular-nums font-semibold text-blue-700">
            {inspected.metrics}
          </div>
          {inspected.notes && (
            <p className="mt-2 pt-2 border-t border-slate-100 text-[11px] text-slate-600">
              {inspected.notes}
            </p>
          )}
        </div>
      )}

      {/* Attach Section Modal */}
      {showAttachForm && (
        <div className="absolute top-16 left-4 z-20 w-80 bg-white border border-slate-200 rounded-lg shadow-lg p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-slate-900">
              Mount Perpendicular Section
            </h4>
            <button
              type="button"
              onClick={() => setShowAttachForm(false)}
              className="text-xs text-slate-400 hover:text-slate-700"
            >
              Close
            </button>
          </div>
          <div className="space-y-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                Section Sheet
              </label>
              <select
                value={newSecPageId}
                onChange={(e) => setNewSecPageId(e.target.value)}
                className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded"
              >
                {pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} — {p.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                Section Label
              </label>
              <input
                type="text"
                value={newSecLabel}
                onChange={(e) => setNewSecLabel(e.target.value)}
                className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                Section Scale
              </label>
              <select
                value={newSecScaleId}
                onChange={(e) => setNewSecScaleId(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded"
              >
                {SCALE_PRESETS.filter((s) => s.id !== 'custom').map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => {
                setShowAttachForm(false);
                onStartDrawSectionCutOnPlan(floorPage?.id ?? '');
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-purple-700 hover:text-purple-800"
            >
              <Scissors className="w-3.5 h-3.5" />
              Draw Cut Line on Plan
            </button>
            <button
              type="button"
              onClick={() => {
                if (!floorPage || !newSecPageId) return;
                onAddSectionAttachment({
                  label: newSecLabel.trim() || 'Section',
                  floorPlanPageId: floorPage.id,
                  sectionPageId: newSecPageId,
                  cutLineStart: {
                    x: floorPage.widthPt * 0.25,
                    y: floorPage.heightPt * 0.5,
                  },
                  cutLineEnd: {
                    x: floorPage.widthPt * 0.75,
                    y: floorPage.heightPt * 0.5,
                  },
                  baseElevationFt: 0,
                  flipDirection: false,
                  scaleId: newSecScaleId,
                });
                setShowAttachForm(false);
              }}
              className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded hover:bg-blue-700"
            >
              Mount Centered
            </button>
          </div>
        </div>
      )}

      {/* Collapsible Bottom Control Dock (Zero Viewport Occlusion) */}
      <div
        className={`absolute bottom-4 left-1/2 -translate-x-1/2 z-10 w-[min(920px,94vw)] transition-transform duration-200 ${
          dockCollapsed ? 'translate-y-[calc(100%-34px)]' : 'translate-y-0'
        }`}
      >
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-slate-700 bg-white border border-b-0 border-slate-200 rounded-t-lg shadow-sm hover:bg-slate-50"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                Show 3D Controls
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                Hide Controls
              </>
            )}
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl shadow-lg p-3 space-y-3">
          {/* Dock Top Row: Tabs & Floor Plan Selector */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'view', label: 'Camera & Layers' },
                  { id: 'processes', label: `3D Processes (${processes.length})` },
                  { id: 'sections', label: `Attached Sections (${sectionAttachments.length})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDockTab(t.id)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    dockTab === t.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">Base Floor Plan:</span>
              <select
                value={floorPage?.id ?? ''}
                onChange={(e) => setFloorPlanPageId(e.target.value)}
                className="px-2.5 py-1 text-xs font-medium bg-slate-50 border border-slate-200 rounded-md"
              >
                {pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} — {p.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {dockTab === 'view' && (
            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCameraPreset('iso-ne')}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                >
                  Iso NE
                </button>
                <button
                  type="button"
                  onClick={() => setCameraPreset('iso-nw')}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                >
                  Iso NW
                </button>
                <button
                  type="button"
                  onClick={() => setCameraPreset('top')}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                >
                  Top Plan
                </button>
                <button
                  type="button"
                  onClick={() => setCameraPreset('elev')}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                >
                  Elevation
                </button>
              </div>

              <div className="flex items-center gap-5">
                <label className="flex items-center gap-2 text-xs text-slate-600">
                  <Layers className="w-3.5 h-3.5 text-slate-500" />
                  <span>Explode Layers</span>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={explodeFactor}
                    onChange={(e) => setExplodeFactor(Number(e.target.value))}
                    className="w-28 accent-blue-600"
                  />
                </label>

                <label className="flex items-center gap-2 text-xs text-slate-600">
                  <span>Section Opacity</span>
                  <input
                    type="range"
                    min="0.2"
                    max="1"
                    step="0.05"
                    value={sectionOpacity}
                    onChange={(e) => setSectionOpacity(Number(e.target.value))}
                    className="w-24 accent-purple-600"
                  />
                </label>
              </div>
            </div>
          )}

          {dockTab === 'processes' && (
            <div className="flex flex-wrap items-center gap-2 pt-1 max-h-24 overflow-y-auto">
              {processes.map((proc) => (
                <button
                  key={proc.id}
                  type="button"
                  onClick={() => onToggleProcessVisibility(proc.id)}
                  className={`inline-flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                    proc.visible
                      ? 'bg-white border-slate-300 text-slate-900'
                      : 'bg-slate-100 border-slate-200 text-slate-400'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-sm"
                    style={{ backgroundColor: proc.color }}
                  />
                  <span>{proc.name}</span>
                  {proc.visible ? (
                    <Eye className="w-3 h-3 text-slate-500" />
                  ) : (
                    <EyeOff className="w-3 h-3 text-slate-400" />
                  )}
                </button>
              ))}
            </div>
          )}

          {dockTab === 'sections' && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2 max-h-24 overflow-y-auto">
                {sectionAttachments
                  .filter((s) => s.floorPlanPageId === floorPage?.id)
                  .map((s) => (
                    <div
                      key={s.id}
                      className="inline-flex items-center gap-2 px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md"
                    >
                      <span className="font-medium text-slate-800">{s.label}</span>
                      <button
                        type="button"
                        onClick={() => onDeleteSectionAttachment(s.id)}
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onStartDrawSectionCutOnPlan(floorPage?.id ?? '')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-purple-700 bg-purple-50 border border-purple-200 rounded-md hover:bg-purple-100"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  Draw Cut on Floor Plan
                </button>
                <button
                  type="button"
                  onClick={() => setShowAttachForm(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Attach Section Sheet
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
