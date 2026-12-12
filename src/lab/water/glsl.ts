// Shared GLSL chunks (all in-house).

export const NOISE = /* glsl */ `
float hash21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
vec2 hash22(vec2 p){ float n = hash21(p); return vec2(n, hash21(p+n+17.1)); }
float vnoise(vec2 p){
  vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x), mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x), f.y);
}
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*vnoise(p); p=p*2.03+17.7; a*=.5; } return s; }
// x = distance to nearest cell point, y = distance to second nearest.
vec2 voronoi(vec2 p, float t){
  vec2 i=floor(p), f=fract(p); float d1=8., d2=8.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 g=vec2(float(x),float(y)); vec2 o=hash22(i+g); o=.5+.5*sin(t+6.2831*o);
    float d=length(g+o-f); if(d<d1){ d2=d1; d1=d; } else if(d<d2){ d2=d; }
  }
  return vec2(d1,d2);
}
// Procedural caustic web: bright where the warped cell distance peaks (cell borders).
float caustic(vec2 p, float t){
  vec2 w = vec2(vnoise(p*.6+t*.21), vnoise(p*.6+9.2-t*.17))-.5;
  float a = voronoi(p+w*.9, t*.9).x;
  float b = voronoi(p*1.37-w*.7+4.7, t*.7+2.).x;
  return pow(a,3.5)*2.2 + pow(b,3.5)*1.1;
}
`;

// Analytic stylised sky shared by the sky dome and by water reflections, so they always match.
export const SKY = /* glsl */ `
uniform vec3 uSkyZenith, uSkyHorizon, uSkyGround, uSunDir, uSunColor;
uniform float uCloud, uStars, uTime;
vec3 skyColor(vec3 d){
  float h = max(d.y,0.0);
  vec3 c = mix(uSkyHorizon, uSkyZenith, pow(h, 0.55));
  c = mix(c, uSkyGround, smoothstep(0.0,-0.25,d.y));
  float sd = max(dot(d,uSunDir),0.);
  c += uSunColor * (smoothstep(0.9993,0.9997,sd)*3. + pow(sd, 24.)*0.22 + pow(sd,4.)*0.06);
  if(uCloud>0. && d.y>0.01){
    vec2 p = d.xz/(d.y+0.18)*1.1 + uTime*0.006;
    float n = fbm(p);
    float m = smoothstep(0.50,0.60,n)*smoothstep(0.02,0.22,d.y);
    float lit = smoothstep(0.45,0.75,fbm(p*1.3+uSunDir.xz*0.25));
    vec3 cc = mix(mix(uSkyHorizon,vec3(1.),0.45), vec3(1.0,0.99,0.96), lit);
    c = mix(c, cc, m*uCloud);
  }
  if(uStars>0. && d.y>-0.05){
    vec2 g = d.xz/(abs(d.y)+0.35)*70.; vec2 id=floor(g);
    float s = hash21(id);
    float tw = step(0.975,s) * smoothstep(0.32,0.0,length(fract(g)-0.5)) * (0.6+0.4*sin(uTime*2.+s*90.));
    c += vec3(0.75,0.82,1.)*tw*uStars*3.;
    c += vec3(0.35,0.25,0.6)*uStars*0.35*smoothstep(0.45,0.8,fbm(d.xz/(abs(d.y)+0.4)*1.5+3.));
  }
  return c;
}
`;
