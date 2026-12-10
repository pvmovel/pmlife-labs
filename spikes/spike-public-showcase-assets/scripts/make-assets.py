"""Gera o acervo público de exemplo (yarn assets): duas imagens e um PDF, desenhados aqui, sem nada de terceiros.

As imagens ficam leves para o celular (PNG de 1024 x 576, paleta reduzida). O PDF é escrito à mão, com texto de
verdade (Helvetica e WinAnsi), sem biblioteca. Os textos são genéricos e bilíngues: a placa mostra a mesma imagem
nos dois idiomas.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent.parent / "src" / "Content" / "showcase-assets"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
W, H = 1024, 576
BG, INK, MUTED = (15, 23, 42), (248, 250, 252), (148, 163, 184)


def font(path, size):
    return ImageFont.truetype(path, size)


def save(img, name):
    img.convert("P", palette=Image.ADAPTIVE, colors=64).save(OUT / name, optimize=True)


def journey():
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.text((W // 2, 60), "Mapa da jornada · Journey map", font=font(BOLD, 40), fill=INK, anchor="mm")
    stages = [("Descobrir", "Discover", (59, 130, 246)), ("Entender", "Understand", (16, 185, 129)), ("Decidir", "Decide", (245, 158, 11)),
              ("Usar", "Use", (168, 85, 247)), ("Indicar", "Refer", (239, 68, 68))]
    box_w, gap, top = 160, 36, 200
    left = (W - (len(stages) * box_w + (len(stages) - 1) * gap)) // 2
    for i, (pt, en, color) in enumerate(stages):
        x = left + i * (box_w + gap)
        d.rounded_rectangle((x, top, x + box_w, top + 150), radius=18, fill=color)
        d.text((x + box_w // 2, top + 58), pt, font=font(BOLD, 26), fill=INK, anchor="mm")
        d.text((x + box_w // 2, top + 98), en, font=font(FONT, 22), fill=INK, anchor="mm")
        if i < len(stages) - 1:
            ax = x + box_w + 4
            d.polygon([(ax, top + 65), (ax + gap - 8, top + 75), (ax, top + 85)], fill=MUTED)
    d.line((left, 430, W - left, 430), fill=MUTED, width=3)
    for i, mood in enumerate([0, -1, 1, 1, 2]):
        x = left + i * (box_w + gap) + box_w // 2
        y = 470 - mood * 18
        d.ellipse((x - 12, y - 12, x + 12, y + 12), fill=INK)
    d.text((W // 2, 540), "Dores e ganhos em cada etapa · Pains and gains at each stage", font=font(FONT, 22), fill=MUTED, anchor="mm")
    save(img, "jornada-discovery.png")


def funnel():
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.text((W // 2, 60), "Funil de métricas · Metrics funnel", font=font(BOLD, 40), fill=INK, anchor="mm")
    steps = [("Visita · Visit", 100, (59, 130, 246)), ("Cadastro · Sign-up", 40, (16, 185, 129)), ("Ativação · Activation", 20, (245, 158, 11)),
             ("Retenção · Retention", 10, (239, 68, 68))]
    for i, (label, pct, color) in enumerate(steps):
        y = 130 + i * 100
        width = int(440 * pct / 100) + 460
        x = (W - width) // 2
        d.rounded_rectangle((x, y, x + width, y + 80), radius=14, fill=color)
        d.text((W // 2, y + 40), f"{label}  {pct}%", font=font(BOLD, 26), fill=INK, anchor="mm")
    d.text((W // 2, 548), "North Star: clientes ativos por semana · weekly active customers", font=font(FONT, 20), fill=MUTED, anchor="mm")
    save(img, "funil-metricas.png")


def pdf_text(s):
    return s.encode("cp1252").replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")


def interview_pdf():
    lines = [
        ("F2", 20, "Roteiro de entrevista de discovery"),
        ("F1", 12, "Discovery interview guide"),
        ("F1", 11, ""),
        ("F2", 13, "1. Contexto · Context"),
        ("F1", 11, "Conte como você faz essa tarefa hoje. / Tell me how you do this task today."),
        ("F2", 13, "2. A última vez · The last time"),
        ("F1", 11, "Quando foi a última vez? O que aconteceu? / When was the last time? What happened?"),
        ("F2", 13, "3. A dor · The pain"),
        ("F1", 11, "O que foi mais difícil? Quanto isso custou? / What was hardest? What did it cost?"),
        ("F2", 13, "4. As alternativas · The alternatives"),
        ("F1", 11, "O que você já tentou? / What have you tried already?"),
        ("F2", 13, "5. O fechamento · Wrap-up"),
        ("F1", 11, "Quem mais eu deveria ouvir? / Who else should I talk to?"),
        ("F1", 11, ""),
        ("F1", 10, "Regra de ouro: pergunte sobre o passado, não sobre o futuro. / Golden rule: ask about the past, not the future."),
    ]
    ops = [b"BT", b"56 780 Td"]
    for i, (f, size, text) in enumerate(lines):
        lead = 30 if i == 0 else 22
        ops.append(b"/%s %d Tf" % (f.encode(), size))
        if i:
            ops.append(b"0 -%d Td" % lead)
        ops.append(b"(" + pdf_text(text) + b") Tj")
    ops.append(b"ET")
    stream = b"\n".join(ops)
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
        b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
        b"<< /Title (" + pdf_text("Roteiro de entrevista · Interview guide") + b") /Producer (PMLife Labs) >>",
    ]
    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = []
    for n, body in enumerate(objs, start=1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % n + body + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    for off in offsets:
        out += b"%010d 00000 n \n" % off
    out += b"trailer\n<< /Size %d /Root 1 0 R /Info 7 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)
    (OUT / "template-entrevista.pdf").write_bytes(bytes(out))


OUT.mkdir(parents=True, exist_ok=True)
journey()
funnel()
interview_pdf()
for f in sorted(OUT.iterdir()):
    print(f"{f.name}: {f.stat().st_size} bytes")
