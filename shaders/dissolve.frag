precision highp float;

in vec2 vTextureCoord;
in vec2 vLocalUv;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform float uProgress;
uniform float uTime;
uniform vec3 uEdgeColor;

float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
        u.y
    );
}

float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = p * 2.07 + vec2(1.7, 9.2);
        a *= 0.5;
    }
    return v;
}

void main() {
    vec2 localUv = clamp(vLocalUv, 0.0, 1.0);
    // Feet are at localUv.y = 1.0, head at 0.0 -> dissolve from feet UPWARD!
    float heightFactor = 1.0 - localUv.y;

    float n = fbm(localUv * vec2(7.5, 5.5) + vec2(0.0, uTime * 1.4));
    float threshold = uProgress * 1.38 - 0.14;
    float dissolveVal = heightFactor * 0.68 + n * 0.42;

    float driftAmt = smoothstep(threshold + 0.22, threshold - 0.05, dissolveVal) * uProgress;
    vec2 sampleUv = vTextureCoord;
    sampleUv.x += (n - 0.5) * 0.018 * driftAmt;
    sampleUv.y += driftAmt * 0.022;

    vec4 tex = texture(uTexture, sampleUv);
    if (tex.a < 0.004) {
        finalColor = vec4(0.0);
        return;
    }

    vec3 rgb = tex.rgb / tex.a;
    float mask = smoothstep(threshold - 0.06, threshold + 0.09, dissolveVal);
    float edgeBand = smoothstep(threshold - 0.04, threshold + 0.04, dissolveVal)
                   * (1.0 - smoothstep(threshold + 0.04, threshold + 0.16, dissolveVal));

    vec3 ashColor = mix(rgb, vec3(0.04, 0.07, 0.09), clamp(uProgress * 0.65, 0.0, 0.75));
    vec3 outRgb = mix(ashColor, uEdgeColor * 1.55, edgeBand * 0.92);

    float outAlpha = tex.a * mask;
    finalColor = vec4(outRgb * outAlpha, outAlpha);
}
