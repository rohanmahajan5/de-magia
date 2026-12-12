declare module 'n8ao' {
  import { Pass } from 'postprocessing';
  import { Scene, Camera, Color } from 'three';
  export class N8AOPostPass extends Pass {
    constructor(scene: Scene, camera: Camera, width?: number, height?: number);
    configuration: {
      aoRadius: number; distanceFalloff: number; intensity: number; color: Color;
      halfRes: boolean; aoSamples: number; denoiseSamples: number; denoiseRadius: number;
      gammaCorrection: boolean; [k: string]: unknown;
    };
    setQualityMode(mode: string): void;
    setDisplayMode(mode: string): void;
  }
}

declare module 'three-good-godrays' {
  export const GodraysPass: any;
}
