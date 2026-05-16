import { StyleSheet } from "react-native";
import { theme } from "../../utils/theme";
import {
  STICKY_HEADER_BOTTOM_FADE_HEIGHT,
  STICKY_HEADER_EDGE_PADDING,
} from "./constants";

/** Translucent sticky bar; gradient below uses the same first stop at the seam only (no overlap). */
const STICKY_HEADER_SCRIM = theme.stickyScrim;

export const tabScreenLargeHeaderStyle = StyleSheet.create({
  text: {
    color: theme.textPrimary,
    fontSize: 20,
    fontWeight: "700",
    fontFamily: "monospace",
    marginBottom: 12,
    letterSpacing: 2,
  },
}).text;

export const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: theme.screen,
  },
  scroll: {
    flex: 1,
    backgroundColor: theme.screen,
  },
  content: {
    paddingHorizontal: 16,
    maxWidth: 1200,
    alignSelf: "center",
    width: "100%",
  },
  stickyHeaderOuter: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    /** Do not use flex or full-bleed bg here — keeps height = scrim row only. */
  },
  stickyHeaderScrimRow: {
    position: "relative",
    width: "100%",
    paddingBottom: STICKY_HEADER_EDGE_PADDING,
    backgroundColor: STICKY_HEADER_SCRIM,
  },
  stickyHeaderBottomFade: {
    position: "absolute",
    left: 0,
    right: 0,
    top: "100%",
    height: STICKY_HEADER_BOTTOM_FADE_HEIGHT,
    zIndex: 1,
  },
  stickyHeaderInner: {
    width: "100%",
    paddingHorizontal: 16,
  },
  stickyHeaderInnerWeb: {
    maxWidth: 1200,
    alignSelf: "center",
  },
  stickyTitle: {
    color: theme.textPrimary,
    fontSize: 13,
    fontWeight: "700",
    fontFamily: "monospace",
    letterSpacing: 1.5,
  },
});
