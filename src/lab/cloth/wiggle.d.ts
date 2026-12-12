declare module 'wiggle' {
  import type { Object3D } from 'three';
  export class WiggleBone {
    constructor(target: Object3D, options?: { velocity?: number; maxStretch?: number });
    options: { velocity: number };
    update(dt?: number): void;
    reset(): void;
    dispose(): void;
  }
}
declare module 'wiggle/spring' {
  import type { Object3D } from 'three';
  export class WiggleBone {
    constructor(target: Object3D, options?: { stiffness?: number; damping?: number });
    update(dt?: number): void;
    reset(): void;
    dispose(): void;
  }
}
declare module '*?url' {
  const url: string;
  export default url;
}
