/**
 * How far a channel of a translucent texel may be from its exact blend (SPEC §6.7): 1 on
 * SwiftShader, which CI and a local run with `CI=1` use. Hardware rounds the source and the
 * destination to 8 bits apart before it adds them: at most 1.004 off on Intel UHD and 1.059
 * on the RTX 4060 over every source, destination and alpha. 1.06 admits no larger error, as
 * the next one a channel can have is 271/255 = 1.063.
 */
export const BLEND_TOLERANCE = process.env.CI ? 1 : 1.06;
