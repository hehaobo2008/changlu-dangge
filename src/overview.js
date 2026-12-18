import { Vector3 } from 'three';

// Fit the whole row of miniature landscapes into the part of the page
// reserved for the map, keeping both outer bounds and vertical elevation in frame.
export function frameIslandMap(camera, zones, width, height) {
  const portrait = width <= height;
  const back = (portrait ? new Vector3(.08, 1.35, -.42) : new Vector3(.99, .48, .10)).normalize();
  const right = new Vector3().crossVectors(camera.up, back).normalize();
  const up = new Vector3().crossVectors(back, right);
  const midY = zones.reduce((s, z) => s + (z.ovY || 0), 0) / zones.length;
  const midX = zones.reduce((s, z) => s + (z.ovX || 0), 0) / zones.length;
  const midZ = ((zones[0].ovZ ?? zones[0].center) + (zones.at(-1).ovZ ?? zones.at(-1).center)) / 2;
  const origin = new Vector3(midX, 20 + midY, midZ);
  const fov = portrait ? 38 : 35;
  const tanY = Math.tan(fov * Math.PI / 360);
  const tanX = tanY * width / height;
  const left = portrait ? -.26 : -.96, rightEdge = portrait ? .92 : .96;
  const bottom = -1 + 2 * Math.min(54, height * .08) / height;
  const top = 1 - 2 * (portrait ? Math.min(108, height * .16) : Math.min(72, height * .10)) / height;
  const middleX = (left + rightEdge) / 2, middleY = (top + bottom) / 2;
  let distance = 0;
  for (const zone of zones) {
    const ox = zone.ovX || 0, oy = zone.ovY || 0, oz = zone.ovZ ?? zone.center;
    for (const x of [-158, 158]) for (const z of [-154, 154]) for (const y of [-20, 78]) {
      const corner = new Vector3(ox + x, oy + y, oz + z).sub(origin);
      const depth = corner.dot(back), h = corner.dot(right) / tanX, v = corner.dot(up) / tanY;
      distance = Math.max(distance, (h + rightEdge * depth) / (rightEdge - middleX),
        (-h - left * depth) / (middleX - left), (v + top * depth) / (top - middleY),
        (-v - bottom * depth) / (middleY - bottom));
    }
  }
  const look = origin.addScaledVector(right, -middleX * distance * tanX)
    .addScaledVector(up, -middleY * distance * tanY);
  camera.position.copy(look).addScaledVector(back, distance);
  camera.lookAt(look);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return look;
}
