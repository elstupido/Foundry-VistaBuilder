    // The fog's look. Our own, written for the public module (2026-12-01) from what the fog has to do: lay the
    // fog's picture over the ground not yet seen, darker toward the canvas's corners, dirtied by the grunge
    // picture, and let the mist eat at the soft edge where seen ground meets unseen.
    vec4 _main() {
      vec2 px = vMeshUvs * canvasSize;
      float seen = texture2D(revealTex, vec2(vMeshUvs.x, 0.5)).r;

      vec3 cloth = texture2D(seamlessTex, px / seamlessSize).rgb * fogTint;
      float corner = smoothstep(0.6, 1.5, length((vMeshUvs - 0.5) * 2.0));
      cloth *= mix(vec3(1.0), vignetteColor, corner);
      cloth *= mix(vec3(1.0), texture2D(grungeTex, px / grungeSize).rgb, grungePower);

      float cover = 1.0 - seen;
      if ( animateFog > 0.5 ) {
        float edge = 4.0 * seen * (1.0 - seen);
        cover += edge * (0.5 - mist(px / 205.0).r) * 0.9;
      }
      cover = clamp(cover, 0.0, 1.0) * alpha;
      return vec4(cloth * cover, cover);
    }
