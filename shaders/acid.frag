precision highp float;

in vec2 vTextureCoord;
in vec2 vScreenPx;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform float uTime;
uniform vec2 uCamOffset;
uniform vec2 uViewportHalf;
uniform float uCamZoom;

float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
        u.y
    );
}

float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = p * 2.02 + vec2(4.3, 1.9);
        a *= 0.5;
    }
    return v;
}

void main() {
    vec4 maskTex = texture(uTexture, vTextureCoord);
    if (maskTex.a < 0.015) {
        finalColor = vec4(0.0);
        return;
    }

    // World-space domain-warped liquid caustics (silky toxic emerald currents, zero pinpricks!)
    vec2 worldPx = (vScreenPx - uViewportHalf) / max(uCamZoom, 0.25) + uCamOffset;
    vec2 wp = worldPx * 0.014;

    vec2 warp = vec2(
        fbm(wp * 1.4 + vec2(uTime * 0.22, -uTime * 0.14)),
        fbm(wp * 1.4 + vec2(-uTime * 0.16, uTime * 0.20) + vec2(5.2, 1.3))
    );

    float flow = fbm(wp * 2.1 + warp * 1.45 + vec2(uTime * 0.12, uTime * 0.08));
    // Ridged luminous caustic veins
    float veins = 1.0 - abs(flow * 2.0 - 1.0);
    veins = pow(clamp(veins, 0.0, 1.0), 3.0);

    // Subtle soft glowing gas pockets
    float glowPool = smoothstep(0.58, 0.86, fbm(wp * 3.1 - vec2(0.0, uTime * 0.35)));

    vec3 abyssGreen = vec3(0.02, 0.18, 0.10);
    vec3 toxicJade = vec3(0.06, 0.58, 0.30);
    vec3 neonEmerald = vec3(0.22, 1.0, 0.53);
    vec3 causticHot = vec3(0.66, 1.0, 0.58);

    vec3 col = mix(abyssGreen, toxicJade, smoothstep(0.18, 0.78, flow));
    col = mix(col, neonEmerald, veins * 0.85);
    col += causticHot * glowPool * 0.42;

    // Soft glowing shoreline rim along smooth alpha edge
    float edgeGlow = smoothstep(0.92, 0.35, maskTex.a) * smoothstep(0.04, 0.32, maskTex.a);
    col = mix(col, vec3(0.32, 1.0, 0.62), edgeGlow * 0.8);

    float outA = smoothstep(0.04, 0.55, maskTex.a) * 0.94;
    finalColor = vec4(col * outA, outA);
}
