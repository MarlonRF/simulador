/** Os modelos que o aplicativo oferece. Um modelo novo entra aqui com uma linha. */
import type { Modelo } from "../nucleo/contrato.ts";
import { bando } from "./bando.ts";
import { economia } from "./economia.ts";
import { vila } from "./vila.ts";
import { vila_anos } from "./vila_anos.ts";

export const MODELOS: Record<string, Modelo<any>> = { vila, vila_anos, bando, economia };
