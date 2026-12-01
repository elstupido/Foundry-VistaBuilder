    // The fog's drifting mist. Our own, written for the public module (2026-12-01): value noise summed over four
    // sizes, two sheets of it sliding across each other, the second pushed about by the first.
    float vbFogHash(in vec2 p) {
      return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5453);
    }

    float vbFogNoise(in vec2 p) {
      vec2 cell = floor(p);
      vec2 f = fract(p);
      vec2 s = f * f * (3.0 - (2.0 * f));
      float a = vbFogHash(cell);
      float b = vbFogHash(cell + vec2(1.0, 0.0));
      float c = vbFogHash(cell + vec2(0.0, 1.0));
      float d = vbFogHash(cell + vec2(1.0, 1.0));
      return mix(mix(a, b, s.x), mix(c, d, s.x), s.y);
    }

    float vbFogSum(in vec2 p) {
      float total = 0.0;
      float weight = 0.5;
      for ( int i = 0; i < 4; i++ ) {
        total += weight * vbFogNoise(p);
        p = (p * 2.03) + vec2(17.0, 9.0);
        weight *= 0.5;
      }
      return total;
    }

    vec3 mist(in vec2 uv) {
      float slow = vbFogSum((uv * 3.0) + vec2(time * 0.050, time * 0.020));
      float fast = vbFogSum((uv * 5.5) - vec2(time * 0.030, time * -0.040) + (slow * 1.5));
      return vec3((mix(slow, fast, 0.5) * 1.7) - 0.25);
    }
