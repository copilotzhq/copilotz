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
    d: "M520 306.1C528.4 306.1 536.9 306 545.3 305.8L545.3 458.6L520.4 458.5C520.1 442.2 520.6 425.2 520.5 408.8L520 306.1Z",
  },
  {
    fill: INK,
    d: "M520.0 352.1a46.0 46.0 0 1 1 92.0 0a46.0 46.0 0 1 1 -92.0 0ZM543.6 352.1a22.4 22.4 0 1 0 44.8 0a22.4 22.4 0 1 0 -44.8 0Z",
  },
  {
    fill: INK,
    d: "M671.3 347.5C702 343.6 730 365.3 733.8 396C737.7 426.7 715.8 454.7 685.2 458.4C654.6 462.1 626.8 440.4 623 409.9C619.1 379.3 640.8 351.4 671.3 347.5ZM683.7 437.8C692.3 435.5 698.7 432.1 703.3 424.1C712.8 407.4 709.1 381.9 691.6 371.9C684.8 367.9 679.3 367.9 671.8 368.4C669.3 369.4 666.8 370.3 664.4 371.7C640.8 385 641.7 425.1 667.3 435.6C672.7 437.8 677.8 438.1 683.7 437.8Z",
  },
  { fill: INK, d: "M710.2 347.3L733.8 347.3L733.3 458.5L710.3 458.5L710.2 347.3Z" },
  { fill: INK, d: "M744.8 347.3L768.4 347.3L767.9 458.5L744.9 458.5L744.8 347.3Z" },
  {
    fill: BLUE,
    d: "M752.2 302.7C772.6 301.3 778.9 324.6 759.9 333.8C753.7 333.7 747.9 332.3 744.2 326.7C742.1 323.3 741.3 319.1 742.2 315.1C743.6 308.8 747.1 306 752.2 302.7Z",
  },
  { fill: INK, d: "M779.4 347.3L803 347.3L802.5 458.5L779.5 458.5L779.4 347.3Z" },
  {
    fill: INK,
    d: "M779.4 403.0A55.4 55.4 0 0 1 855.6 351.6L846.7 373.5A31.8 31.8 0 0 0 803.0 403.0Z",
  },
  {
    fill: INK,
    d: "M890.9 346.9C910.3 346.6 932.1 347.2 951.6 347.3L951.5 369.6C934.8 389.7 912.2 416.1 897 436.7L953.6 436.5C953.6 443.9 953.5 451.3 953.4 458.6L930.3 458.5L869.7 458.6L869.6 433.8C886.8 411.5 907.4 390.7 924.9 367.5L868.8 367.3C868.6 360.8 868.9 353.8 869.1 347.2C876.3 347.2 883.7 347 890.9 346.9Z",
  },
];

/** The mark alone, in a square. */
export const PAIRZ_MARK: Drawing = { viewBox: "100 184 400 400", paths: MARK };

/** The mark and the name. */
export const PAIRZ_FULL: Drawing = { viewBox: "100 184 853.6 400", paths: [...MARK, ...NAME] };
