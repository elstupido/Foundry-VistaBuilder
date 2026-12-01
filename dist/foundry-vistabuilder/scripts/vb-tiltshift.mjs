/**
 * vb-tiltshift: the tilt-shift camera on a scene, as a screen filter. A sharp horizontal
 * band across the screen and a blur that grows above and below it, so a city seen from a
 * tilted camera reads as a model. Our own code.
 *
 * A scene opts in with flags["vistabuilder-fx"].tiltShift = {
 *   focus: 0.5,   // the sharp band's centre, as a fraction of the screen height from the top
 *   band: 0.12,   // half the sharp band's height, same units
 *   fade: 0.30,   // how far past the band the blur takes to reach full strength, same units
 *   blur: 8       // the full blur's radius, in screen pixels
 * }
 * The filter sits on canvas.environment, the group that holds the map, the tiles, the
 * tokens and the lighting; the grid, token borders and other controls are in the interface
 * group and stay sharp. The band is measured on the screen, not the map, so it stays put
 * while the view scrolls and zooms. Writing or clearing the flag takes effect at once.
 * The flag is in the vistabuilder-fx namespace, not foundry-vistabuilder: any flag under foundry-vistabuilder makes
 * the scene a vista (vistabuilder.mjs, managedScenes), with its elevation-as-depth tokens.
 */

const FLAG = "tiltShift";

const FRAG = `
  varying vec2 vTextureCoord;
  uniform sampler2D uSampler;
  uniform vec4 inputSize;
  uniform vec4 inputClamp;
  uniform vec4 outputFrame;
  uniform vec2 screenSize;
  uniform float focus;
  uniform float band;
  uniform float fade;
  uniform float blur;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  }

  void main() {
    // this pixel on the screen, in screen pixels, and its height as a fraction of the screen
    vec2 px = vTextureCoord * inputSize.xy + outputFrame.xy;
    float d = abs(px.y / screenSize.y - focus);
    float r = blur * smoothstep(band, band + fade, d);
    vec4 c = texture2D(uSampler, vTextureCoord);
    if ( r < 0.5 ) {
      gl_FragColor = c;
      return;
    }
    // 32 taps over a disc of radius r on a golden-angle spiral, turned per pixel so the
    // taps do not print a pattern
    vec4 acc = c;
    float turn = hash(px) * 6.2831853;
    for ( int i = 0; i < 32; i++ ) {
      float fi = float(i) + 0.5;
      float a = fi * 2.39996323 + turn;
      vec2 o = vec2(cos(a), sin(a)) * sqrt(fi / 32.0) * r;
      acc += texture2D(uSampler, clamp(vTextureCoord + o * inputSize.zw, inputClamp.xy, inputClamp.zw));
    }
    gl_FragColor = acc / 33.0;
  }
`;

class TiltShiftFilter extends PIXI.Filter {
  constructor(cfg) {
    super(undefined, FRAG, {screenSize: [1, 1], focus: 0.5, band: 0.12, fade: 0.3, blur: 8});
    this.configure(cfg);
  }

  configure(cfg = {}) {
    for ( const k of ["focus", "band", "fade", "blur"] ) {
      if ( Number.isFinite(cfg[k]) ) this.uniforms[k] = cfg[k];
    }
  }

  /** @override */
  apply(filterManager, input, output, clearMode) {
    const s = canvas.app.renderer.screen;
    this.uniforms.screenSize = [s.width, s.height];
    filterManager.applyFilter(this, input, output, clearMode);
  }
}

let filter = null;

/** Put the filter on the environment group when the viewed scene carries the flag; take it
 * off when it does not. */
function sync() {
  const env = canvas.environment;
  if ( !env ) return;
  const cfg = canvas.scene?.flags?.["vistabuilder-fx"]?.[FLAG];
  if ( !cfg ) {
    if ( filter ) {
      const rest = (env.filters ?? []).filter(f => f !== filter);
      env.filters = rest.length ? rest : null;
      filter = null;
    }
    return;
  }
  if ( filter && (env.filters ?? []).includes(filter) ) {
    filter.configure(cfg);
    return;
  }
  filter = new TiltShiftFilter(cfg);
  env.filters = [...(env.filters ?? []), filter];
}

Hooks.on("canvasReady", sync);
Hooks.on("canvasTearDown", () => { filter = null; });
Hooks.on("updateScene", (scene, change) => {
  if ( scene.id !== canvas.scene?.id ) return;
  if ( foundry.utils.hasProperty(change, "flags.vistabuilder-fx") ) sync();
});
