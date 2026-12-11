precision highp float;

in vec2 vTextureCoord;
in vec2 vLocalUv;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform float uTime;
uniform float uFlash;
uniform float uHideShimmer;
uniform float uSwayAmp;
uniform vec3 uTintColor;

void main() {
    vec2 localUv = clamp(vLocalUv, 0.0, 1.0);
    vec2 uv = vTextureCoord;

    // Subtle cloth / hair / foliage wave anchored at top
    if (uSwayAmp > 0.0001) {
        float wave = sin(uTime * 4.2 + localUv.y * 9.0) * uSwayAmp * localUv.y;
        uv.x += wave;
    }

    vec4 tex = texture(uTexture, uv);
    if (tex.a < 0.004) {
        finalColor = vec4(0.0);
        return;
    }

    vec3 rgb = tex.rgb / tex.a;
    float a = tex.a;

    rgb *= uTintColor;

    // Bush hiding emerald ethereal shimmer
    if (uHideShimmer > 0.001) {
        float shimmer = 0.5 + 0.5 * sin(uTime * 6.5 - localUv.y * 14.0);
        vec3 emerald = vec3(0.22, 1.0, 0.55);
        rgb = mix(rgb, emerald, (0.24 + 0.28 * shimmer) * uHideShimmer);
        a *= mix(1.0, 0.52 + 0.08 * shimmer, uHideShimmer);
    }

    // Hit flash
    if (uFlash > 0.001) {
        rgb = mix(rgb, vec3(1.0, 0.96, 0.92), clamp(uFlash, 0.0, 1.0));
    }

    finalColor = vec4(rgb * a, a);
}
