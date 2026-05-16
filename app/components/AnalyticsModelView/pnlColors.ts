import { styles } from "./styles";

/** Green if positive, red if negative; default text color at zero. */
export const pnlColorStyle = (n: number) => {
  if (n > 0) return styles.positive;
  if (n < 0) return styles.negative;
  return undefined;
};
