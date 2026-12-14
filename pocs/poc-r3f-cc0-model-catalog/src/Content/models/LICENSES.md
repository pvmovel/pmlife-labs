# Licenças dos modelos da cidade (US68)

Todo arquivo desta pasta vem de um pacote **CC0 1.0** (domínio público: uso comercial liberado, sem crédito obrigatório).
O teste `src/tests/ModelCatalog.spec.ts` falha se um arquivo de `glb/` ou de `textures/` estiver fora desta tabela, ou com
licença diferente de `CC0-1.0` (o cenário Gherkin "Asset sem licença barra o CI", da US65).

Os arquivos foram baixados em 2026-12-13 e preparados por `scripts/prepare-models.mjs`: uma malha e um material por modelo,
a origem no centro do chão, as coordenadas de textura levadas para o atlas único e a compressão Meshopt.

## Pacotes

| Pacote | Autor | Versão | Fonte | Licença conferida em |
| :--- | :--- | :--- | :--- | :--- |
| `kenney-commercial` | Kenney | City Kit (Commercial) 2.1 | https://kenney.nl/assets/city-kit-commercial | `License.txt` / `LICENSE.txt` do pacote (CC0, crédito opcional) |
| `kenney-suburban` | Kenney | City Kit (Suburban) 2.0 | https://kenney.nl/assets/city-kit-suburban | `License.txt` / `LICENSE.txt` do pacote (CC0, crédito opcional) |
| `kaykit-city` | Kay Lousberg (KayKit) | City Builder Bits 1.0 | https://github.com/KayKit-Game-Assets/KayKit-City-Builder-Bits-1.0 | `License.txt` / `LICENSE.txt` do pacote (CC0, crédito opcional) |
| `kenney-nature` | Kenney | Nature Kit 2.1 | https://kenney.nl/assets/nature-kit | `License.txt` / `LICENSE.txt` do pacote (CC0, crédito opcional) |

**Ficaram de fora:** Quaternius (a licença do site proíbe redistribuir os arquivos, e este repositório é público) e os
modelos de rua prontos dos pacotes (as ruas da cidade são desenhadas pelo traçado da US79).

## Arquivos

| Arquivo | Pacote | Origem | Licença |
| :--- | :--- | :--- | :--- |
| `glb/kenney-commercial-loja-a.glb` | Kenney, City Kit (Commercial) 2.1 | building-a.glb | CC0-1.0 |
| `glb/kenney-commercial-loja-larga.glb` | Kenney, City Kit (Commercial) 2.1 | building-e.glb | CC0-1.0 |
| `glb/kenney-commercial-comercial-i.glb` | Kenney, City Kit (Commercial) 2.1 | building-i.glb | CC0-1.0 |
| `glb/kenney-commercial-comercial-l.glb` | Kenney, City Kit (Commercial) 2.1 | building-l.glb | CC0-1.0 |
| `glb/kenney-commercial-torre-a.glb` | Kenney, City Kit (Commercial) 2.1 | building-skyscraper-a.glb | CC0-1.0 |
| `glb/kenney-commercial-torre-d.glb` | Kenney, City Kit (Commercial) 2.1 | building-skyscraper-d.glb | CC0-1.0 |
| `glb/kenney-suburban-casa-a.glb` | Kenney, City Kit (Suburban) 2.0 | building-type-a.glb | CC0-1.0 |
| `glb/kenney-suburban-casa-b.glb` | Kenney, City Kit (Suburban) 2.0 | building-type-b.glb | CC0-1.0 |
| `glb/kenney-suburban-casa-f.glb` | Kenney, City Kit (Suburban) 2.0 | building-type-f.glb | CC0-1.0 |
| `glb/kenney-suburban-casa-t.glb` | Kenney, City Kit (Suburban) 2.0 | building-type-t.glb | CC0-1.0 |
| `glb/kaykit-city-bloco-a.glb` | Kay Lousberg (KayKit), City Builder Bits 1.0 | building_A_withoutBase.gltf | CC0-1.0 |
| `glb/kaykit-city-bloco-c.glb` | Kay Lousberg (KayKit), City Builder Bits 1.0 | building_C_withoutBase.gltf | CC0-1.0 |
| `glb/kaykit-city-bloco-e.glb` | Kay Lousberg (KayKit), City Builder Bits 1.0 | building_E_withoutBase.gltf | CC0-1.0 |
| `glb/kaykit-city-bloco-h.glb` | Kay Lousberg (KayKit), City Builder Bits 1.0 | building_H_withoutBase.gltf | CC0-1.0 |
| `glb/kenney-nature-arvore.glb` | Kenney, Nature Kit 2.1 | tree_default.glb | CC0-1.0 |
| `glb/kenney-nature-arvore-carvalho.glb` | Kenney, Nature Kit 2.1 | tree_oak.glb | CC0-1.0 |
| `glb/kenney-nature-arvore-cone.glb` | Kenney, Nature Kit 2.1 | tree_cone.glb | CC0-1.0 |
| `glb/kenney-nature-pinheiro.glb` | Kenney, Nature Kit 2.1 | tree_pineRoundA.glb | CC0-1.0 |
| `glb/kenney-nature-palmeira.glb` | Kenney, Nature Kit 2.1 | tree_palmTall.glb | CC0-1.0 |
| `glb/kenney-nature-arvore-pequena.glb` | Kenney, Nature Kit 2.1 | tree_small.glb | CC0-1.0 |
| `glb/kenney-nature-arbusto.glb` | Kenney, Nature Kit 2.1 | plant_bush.glb | CC0-1.0 |
| `glb/kenney-nature-arbusto-grande.glb` | Kenney, Nature Kit 2.1 | plant_bushLarge.glb | CC0-1.0 |
| `glb/kenney-nature-flores.glb` | Kenney, Nature Kit 2.1 | flower_redA.glb | CC0-1.0 |
| `glb/kenney-nature-grama-alta.glb` | Kenney, Nature Kit 2.1 | grass_large.glb | CC0-1.0 |
| `glb/kenney-nature-pedra.glb` | Kenney, Nature Kit 2.1 | rock_largeA.glb | CC0-1.0 |
| `glb/kenney-nature-vaso.glb` | Kenney, Nature Kit 2.1 | pot_large.glb | CC0-1.0 |
| `glb/kenney-nature-toco.glb` | Kenney, Nature Kit 2.1 | stump_round.glb | CC0-1.0 |
| `glb/kenney-suburban-floreira.glb` | Kenney, City Kit (Suburban) 2.0 | planter.glb | CC0-1.0 |
| `glb/kaykit-city-banco.glb` | Kay Lousberg (KayKit), City Builder Bits 1.0 | bench.gltf | CC0-1.0 |
| `glb/kaykit-city-poste.glb` | Kay Lousberg (KayKit), City Builder Bits 1.0 | streetlight.gltf | CC0-1.0 |
| `glb/kaykit-city-semaforo.glb` | Kay Lousberg (KayKit), City Builder Bits 1.0 | trafficlight_A.gltf | CC0-1.0 |
| `glb/kaykit-city-hidrante.glb` | Kay Lousberg (KayKit), City Builder Bits 1.0 | firehydrant.gltf | CC0-1.0 |
| `glb/kaykit-city-cacamba.glb` | Kay Lousberg (KayKit), City Builder Bits 1.0 | dumpster.gltf | CC0-1.0 |
| `textures/atlas-1024.png` | todos os pacotes | City Kit (Commercial) 2.1: colormap.png; City Kit (Suburban) 2.0: colormap.png; City Builder Bits 1.0: citybits_texture.png; Nature Kit 2.1: as cores lisas dos materiais | CC0-1.0 |
| `textures/atlas-512.png` | todos os pacotes | o atlas de 1024 px reduzido | CC0-1.0 |
