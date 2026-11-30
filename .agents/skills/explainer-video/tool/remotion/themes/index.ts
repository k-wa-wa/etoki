import type { ThemeName } from "../../src/schema";
import type { Theme } from "../theme";
import { whiteboard } from "./whiteboard";
import { editorial } from "./editorial";
import { blueprint } from "./blueprint";

export const themes: Record<ThemeName, Theme> = { whiteboard, editorial, blueprint };
