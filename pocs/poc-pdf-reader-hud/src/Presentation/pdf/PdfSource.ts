// A porta do PDF: o leitor só conhece isto. O adaptador do pdf.js (pdfjsSource.ts) fica no chunk carregado sob
// demanda; os testes de tela usam um PDF falso, sem pdf.js nem canvas.
import type { OutlineNode } from '../../Domain/Outline';

export interface PdfPage {
  /** O tamanho da página em pontos, na escala 1. */
  width: number;
  height: number;
  /** Desenha a página no canvas na escala pedida (multiplicada pela densidade da tela dentro do adaptador). */
  render(canvas: HTMLCanvasElement, scale: number): Promise<void>;
  /** Monta a camada de texto (o texto transparente sobre o desenho, para o leitor de tela, a seleção e a busca). */
  renderText(container: HTMLElement, scale: number): Promise<void>;
  /** Cancela o desenho em andamento e libera a memória da página. */
  release(): void;
}

export interface PdfDocument {
  pageCount: number;
  outline(): Promise<OutlineNode[]>;
  page(n: number): Promise<PdfPage>;
  destroy(): void;
}

export type PdfSource = (url: string) => Promise<PdfDocument>;
