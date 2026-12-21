// Reflection environment for metals: a neutral studio (after three's RoomEnvironment) with light softboxes.
// Built in code (no download); rendered once through PMREM. The walls are warm-neutral grey and the boxes
// white-warm, so brass, copper and silver keep their own colour — no green cast from the backdrop.
import * as THREE from 'three';

export class StudioEnvironment extends THREE.Scene {
  private geo = new THREE.BoxGeometry();
  private mats: THREE.Material[] = [];

  constructor() {
    super();
    const room = this.box(0xb4aea6, 1, THREE.BackSide);
    room.position.set(0, 10, 0);
    room.scale.set(30, 26, 30);
    // floor a little darker than the walls: the lower half of a cup reflects «table», not sky
    const floor = this.box(0x4a4642, 1);
    floor.position.set(0, -2.6, 0);
    floor.scale.set(30, 0.2, 30);
    // key softbox above-left (where the key light is), the brightest
    this.softbox(9, 0xfff0dc, -5, 14, 4, 10, 0.3, 8);
    // long strips left and right: bright edges along cylinders (cups, vases, kettles)
    this.softbox(5, 0xfff6ea, -13, 7, 0, 0.3, 8, 14);
    this.softbox(3.2, 0xfffaf2, 13, 6, -2, 0.3, 6, 10);
    // a low wide box behind the camera: the front of the item is never black
    this.softbox(1.6, 0xfff4e4, 0, 3, 14, 14, 4, 0.3);
    // a dim rim box behind
    this.softbox(2.2, 0xffffff, 3, 8, -13, 8, 5, 0.3);
    // small hot spots: sparkle on polished metal
    this.softbox(14, 0xffffff, -2, 15, -6, 1.5, 0.2, 1.5);
    this.softbox(10, 0xffffff, 7, 12, 6, 1.2, 0.2, 1.2);
  }

  private box(color: number, k: number, side: THREE.Side = THREE.FrontSide) {
    const m = new THREE.MeshBasicMaterial({ color, side });
    m.color.multiplyScalar(k);
    this.mats.push(m);
    const mesh = new THREE.Mesh(this.geo, m);
    this.add(mesh);
    return mesh;
  }

  private softbox(intensity: number, color: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) {
    const b = this.box(color, intensity);
    b.position.set(x, y, z);
    b.scale.set(sx, sy, sz);
  }

  dispose() {
    this.geo.dispose();
    for (const m of this.mats) m.dispose();
  }
}
