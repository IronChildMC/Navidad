// ============================================================
//  POSE EN 3D · muñeco 3D (solo la escena; el renderizado va en pose-game.js)
//  createRig(THREE) -> { group, update(joints, hide), setState(map), dispose() }
//  Se usa dos veces: para la figura objetivo y para tu pose.
// ============================================================

export const COLORS = {
  head: 0xffd166, neck: 0xf4a261, torso: 0x38bdf8, pelvis: 0xa78bfa,
  LU: 0x34d399, LL: 0x10b981, RU: 0xfb923c, RL: 0xf97316,
  handL: 0x6ee7b7, handR: 0xfdba74,
  LT: 0x818cf8, RT: 0xc084fc, LS: 0x6366f1, RS: 0xa855f7, feet: 0xf472b6,
};
const GOOD = { color: 0x22c55e, emissive: 0x0b4d22 };
const BAD = { color: 0xef4444, emissive: 0x55110f };

// [tramo, articulación A, articulación B, radio]
const BONES = [
  ["LU", "shL", "elL", 0.085], ["LL", "elL", "wrL", 0.065],
  ["RU", "shR", "elR", 0.085], ["RL", "elR", "wrR", 0.065],
  ["LT", "hipL", "knL", 0.105], ["LS", "knL", "anL", 0.075],
  ["RT", "hipR", "knR", 0.105], ["RS", "knR", "anR", 0.075],
];
const LIMB_KEYS = BONES.map((b) => b[0]);

export function createRig(T) {
  const group = new T.Group();
  const mat = (hex) => new T.MeshStandardMaterial({ color: hex, roughness: 0.43, metalness: 0.04 });
  const mats = {};
  for (const k of [...LIMB_KEYS, "head", "neck", "torso", "pelvis", "handL", "handR", "feet"]) mats[k] = mat(COLORS[k]);
  mats.eye = new T.MeshStandardMaterial({ color: 0x14231c, roughness: 0.3 });
  mats.hat = mat(0xd62839); mats.fur = mat(0xfff8ea);
  const base = {};
  for (const k of LIMB_KEYS) base[k] = COLORS[k];

  const add = (geo, m) => { const mesh = new T.Mesh(geo, m); group.add(mesh); return mesh; };

  // suelo, aro dorado y sombra
  const floor = add(new T.CircleGeometry(1.15, 48), new T.MeshStandardMaterial({ color: 0x0f2a20, roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2;
  const ring = add(new T.RingGeometry(1.1, 1.15, 64), new T.MeshBasicMaterial({ color: 0xf4c542 }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.004;
  const shadow = add(new T.CircleGeometry(0.5, 32), new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.006;

  // huesos (cilindro + dos esferas)
  const bones = {};
  for (const [k, , , r] of BONES) {
    bones[k] = {
      mesh: add(new T.CylinderGeometry(r * 0.88, r, 1, 18), mats[k]),
      a: add(new T.SphereGeometry(r, 16, 12), mats[k]),
      b: add(new T.SphereGeometry(r * 0.9, 16, 12), mats[k]),
    };
  }
  const neck = { mesh: add(new T.CylinderGeometry(0.066, 0.075, 1, 14), mats.neck) };

  const torso = add(new T.SphereGeometry(1, 24, 16), mats.torso);
  const pelvisBox = add(new T.BoxGeometry(0.44, 0.2, 0.2), mats.pelvis);
  const shS = [add(new T.SphereGeometry(0.105, 16, 12), mats.torso), add(new T.SphereGeometry(0.105, 16, 12), mats.torso)];
  const hipS = [add(new T.SphereGeometry(0.1, 16, 12), mats.pelvis), add(new T.SphereGeometry(0.1, 16, 12), mats.pelvis)];
  const hands = [add(new T.SphereGeometry(0.09, 16, 12), mats.handL), add(new T.SphereGeometry(0.09, 16, 12), mats.handR)];
  const feet = [add(new T.BoxGeometry(0.18, 0.09, 0.3), mats.feet), add(new T.BoxGeometry(0.18, 0.09, 0.3), mats.feet)];

  // cabeza con gorro de Papá Noel
  const head = new T.Group(); group.add(head);
  const skull = new T.Mesh(new T.SphereGeometry(0.22, 24, 18), mats.head); head.add(skull);
  for (const x of [-0.075, 0.075]) { const e = new T.Mesh(new T.SphereGeometry(0.028, 10, 8), mats.eye); e.position.set(x, 0.035, 0.195); head.add(e); }
  const hat = new T.Mesh(new T.ConeGeometry(0.17, 0.34, 20), mats.hat); hat.position.set(0, 0.3, -0.02); hat.rotation.z = -0.3; head.add(hat);
  const pom = new T.Mesh(new T.SphereGeometry(0.055, 12, 10), mats.fur); pom.position.set(0, 0.18, 0); hat.add(pom);
  const brim = new T.Mesh(new T.TorusGeometry(0.19, 0.04, 10, 28), mats.fur); brim.rotation.x = Math.PI / 2; brim.position.set(0, 0.15, 0); head.add(brim);

  const V = (a) => new T.Vector3(a[0], a[1], a[2]);
  const _up = new T.Vector3(0, 1, 0), _d = new T.Vector3(), _m = new T.Matrix4();

  function place(b, A, B, hidden) {
    const show = !hidden && A && B;
    for (const m of [b.mesh, b.a, b.b]) if (m) m.visible = !!show;
    if (!show) return;
    const a = V(A), c = V(B); _d.subVectors(c, a);
    const l = _d.length();
    if (l < 1e-4) { for (const m of [b.mesh, b.a, b.b]) if (m) m.visible = false; return; }
    b.mesh.position.copy(a).add(c).multiplyScalar(0.5);
    b.mesh.quaternion.setFromUnitVectors(_up, _d.normalize());
    b.mesh.scale.set(1, l, 1);
    if (b.a) { b.a.position.copy(a); b.b.position.copy(c); }
  }
  function frame(upV, rightV) {                       // orientación a partir de "arriba" y "derecha"
    const y = upV.clone().normalize();
    const x = rightV.clone().sub(y.clone().multiplyScalar(rightV.dot(y)));
    if (x.lengthSq() < 1e-8) x.set(1, 0, 0);
    x.normalize();
    const z = new T.Vector3().crossVectors(x, y);
    return new T.Quaternion().setFromRotationMatrix(_m.makeBasis(x, y, z));
  }

  // joints: { head, neck, chest, pelvis, shL, shR, elL, ..., anR }  hide: { LS: true, ... }
  function update(J, hide = {}) {
    for (const [k, a, b] of BONES) place(bones[k], J[a], J[b], hide[k]);
    place(neck, J.neck, J.head, false);

    const chest = V(J.chest), pelvis = V(J.pelvis);
    const up = chest.clone().sub(pelvis);
    const qT = frame(up, V(J.shR).sub(V(J.shL)));
    const qP = frame(up, V(J.hipR).sub(V(J.hipL)));
    const tl = up.length();
    torso.position.copy(pelvis).add(chest).multiplyScalar(0.5).add(new T.Vector3(0, 0.02, 0));
    torso.quaternion.copy(qT); torso.scale.set(0.26, tl * 0.58, 0.15);
    pelvisBox.position.copy(pelvis); pelvisBox.quaternion.copy(qP);
    shS[0].position.copy(V(J.shL)); shS[1].position.copy(V(J.shR));
    hipS[0].position.copy(V(J.hipL)); hipS[1].position.copy(V(J.hipR));

    for (const [i, w, vis] of [[0, J.wrL, !hide.LL], [1, J.wrR, !hide.RL]]) { hands[i].visible = !!w && vis; if (w) hands[i].position.copy(V(w)); }
    for (const [i, an, key] of [[0, J.anL, "LS"], [1, J.anR, "RS"]]) {
      const show = !!an && !hide[key]; feet[i].visible = show;
      if (an) { feet[i].quaternion.copy(qP); feet[i].position.copy(V(an)).add(new T.Vector3(0, -0.055, 0.1).applyQuaternion(qP)); }
    }
    head.position.copy(V(J.head)); head.quaternion.copy(qT);
    shadow.position.x = pelvis.x; shadow.position.z = pelvis.z;
  }

  // state: { LU: "ok" | "bad" | undefined, ... } -> verde / rojo / color normal
  function setState(state = {}) {
    for (const k of LIMB_KEYS) {
      const m = mats[k], s = state[k] === "ok" ? GOOD : state[k] === "bad" ? BAD : null;
      m.color.setHex(s ? s.color : base[k]);
      m.emissive.setHex(s ? s.emissive : 0x000000);
    }
  }

  function dispose() {
    group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    Object.values(mats).forEach((m) => m.dispose());
  }

  return { group, update, setState, dispose, parts: { torso, head, bones, hands, feet } };
}
