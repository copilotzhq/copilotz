/**
 * Pairz's logo, the web host's default (`DEFAULT_THEME.logo`): its real
 * paths, from the brand's `pairz-logo.svg`, to a tenth of a unit. The ink
 * (the ring and the name) is `currentColor`, so it takes the text's colour
 * where it sits (navy on light, near-white on dark); the two dots keep the
 * brand's own colours, and read on either: blue for you, cyan for your agent.
 */
import type { Drawing } from "./picture.ts";

const INK = "currentColor";
const CYAN = "#19F9F0";
const BLUE = "#3A8CFE";

/** The mark: the ring (with its notch), you, your agent. */
const MARK = [
  {
    fill: INK,
    d: "M151.1 250.5A200.0 200.0 0 1 1 123.6 289.8L176.6 326.9A136.0 136.0 0 1 0 204.1 287.6Z",
  },
  { fill: BLUE, d: "M222.0 384.0a34.0 34.0 0 1 0 68.0 0a34.0 34.0 0 1 0 -68.0 0Z" },
  { fill: CYAN, d: "M314.0 384.0a34.0 34.0 0 1 0 68.0 0a34.0 34.0 0 1 0 -68.0 0Z" },
];

/** The name, "Pairz", letter by letter (the i and its dot apart). */
const NAME = [
  {
    fill: INK,
    d: "M564 306.1C572.4 306.1 580.9 306 589.3 305.8L589.3 458.6L564.4 458.5C564.1 442.2 564.6 425.2 564.5 408.8L564 306.1Z",
  },
  {
    fill: INK,
    d: "M564 352.1a46 46 0 1 1 92 0a46 46 0 1 1 -92 0ZM587.6 352.1a22.4 22.4 0 1 0 44.8 0a22.4 22.4 0 1 0 -44.8 0Z",
  },
  {
    fill: INK,
    d: "M715.3 347.5C746 343.6 774 365.3 777.8 396C781.7 426.7 759.8 454.7 729.2 458.4C698.6 462.1 670.8 440.4 667 409.9C663.1 379.3 684.8 351.4 715.3 347.5ZM727.7 437.8C736.3 435.5 742.7 432.1 747.3 424.1C756.8 407.4 753.1 381.9 735.6 371.9C728.8 367.9 723.3 367.9 715.8 368.4C713.3 369.4 710.8 370.3 708.4 371.7C684.8 385 685.7 425.1 711.3 435.6C716.7 437.8 721.8 438.1 727.7 437.8Z",
  },
  { fill: INK, d: "M754.2 347.3L777.8 347.3L777.3 458.5L754.3 458.5L754.2 347.3Z" },
  { fill: INK, d: "M788.8 347.3L812.4 347.3L811.9 458.5L788.9 458.5L788.8 347.3Z" },
  {
    fill: BLUE,
    d: "M796.2 302.7C816.6 301.3 822.9 324.6 803.9 333.8C797.7 333.7 791.9 332.3 788.2 326.7C786.1 323.3 785.3 319.1 786.2 315.1C787.6 308.8 791.1 306 796.2 302.7Z",
  },
  { fill: INK, d: "M823.4 347.3L847 347.3L846.5 458.5L823.5 458.5L823.4 347.3Z" },
  { fill: INK, d: "M823.4 403A55.4 55.4 0 0 1 899.6 351.6L890.7 373.5A31.8 31.8 0 0 0 847 403Z" },
  {
    fill: INK,
    d: "M934.9 346.9C954.3 346.6 976.1 347.2 995.6 347.3L995.5 369.6C978.8 389.7 956.2 416.1 941 436.7L997.6 436.5C997.6 443.9 997.5 451.3 997.4 458.6L974.3 458.5L913.7 458.6L913.6 433.8C930.8 411.5 951.4 390.7 968.9 367.5L912.8 367.3C912.6 360.8 912.9 353.8 913.1 347.2C920.3 347.2 927.7 347 934.9 346.9Z",
  },
];

/** The mark alone, in a square. */
export const PAIRZ_MARK: Drawing = { viewBox: "100 184 400 400", paths: MARK };

/** The mark and the name. */
export const PAIRZ_FULL: Drawing = { viewBox: "100 184 897.6 400", paths: [...MARK, ...NAME] };
