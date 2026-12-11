precision highp float;

in vec2 vTextureCoord;
in vec2 vLocalUv;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform float uDesaturate;
uniform float uVignette;
uniform float uDanger;
uniform float uVictoryFlare;
uniform float uTime;

void main() {
    vec4 tex = texture(uTexture, vTextureCoord);
    vec2 uv = clamp(vLocalUv, 0.0, 1.0);

    vec3 col = tex.rgb;

    // Cool moonlight shadow grade (REF-5 deep teal/blue-black richness)
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 coolShadows = mix(vec3(0.015, 0.045, 0.065), col, smoothstep(0.0, 0.26, luma));
    col = mix(col, coolShadows, 0.28);

    // Slow-motion death desaturation
    if (uDesaturate > 0.001) {
        vec3 gray = vec3(luma * 0.85, luma * 0.92, luma * 0.95);
        col = mix(col, gray, clamp(uDesaturate, 0.0, 1.0));
    }

    // Victory toxic emerald flare
    if (uVictoryFlare > 0.001) {
        float radial = 1.0 - length((uv - 0.5) * vec2(1.3, 1.0));
        col += vec3(0.18, 0.95, 0.52) * max(radial, 0.0) * uVictoryFlare * 0.65;
    }

    // Strong cinematic vignette
    vec2 d = (uv - 0.5) * vec2(1.28, 1.08);
    float distSq = dot(d, d);
    float vig = 1.0 - smoothstep(0.28, 0.96, distSq) * uVignette;
    col *= clamp(vig, 0.22, 1.0);

    // Low-HP / hit danger crimson border pulse
    if (uDanger > 0.001) {
        float pulse = 0.7 + 0.3 * sin(uTime * 8.0);
        float edge = smoothstep(0.32, 0.88, distSq);
        col = mix(col, vec3(0.88, 0.12, 0.16), edge * uDanger * pulse * 0.52);
    }

    finalColor = vec4(col, tex.a);
}
