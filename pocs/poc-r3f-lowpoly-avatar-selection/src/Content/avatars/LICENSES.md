# Licenças dos avatares (US65)

Todo arquivo desta pasta vem de um pacote **CC0 1.0** (domínio público: uso comercial liberado, sem crédito obrigatório).
O teste `src/tests/AvatarCatalog.spec.ts` falha se um arquivo de `models/` ou de `textures/` estiver fora desta tabela,
ou com licença diferente de `CC0-1.0` (o cenário Gherkin "Asset sem licença barra o CI").

Os arquivos foram baixados em 2026-12-12 e preparados por `scripts/prepare-avatars.mjs`: só os clipes usados, sem as
armas e os objetos na mão, com a malha juntada por material, a marca das partes que aceitam cor e a compressão Meshopt.
As texturas são as paletas de cada pacote, tiradas de dentro dos GLB e reduzidas a 512 e 256 px.

## Pacotes

| Pacote | Autor | Versão | Fonte | Licença conferida em |
| :--- | :--- | :--- | :--- | :--- |
| `kenney` | Kenney | Mini Characters 2.0 | https://kenney.nl/assets/mini-characters | `License.txt` do zip (Kenney, CC0, "crediting is not a requirement") |
| `kaykit` | Kay Lousberg | KayKit Adventurers 1.0 + Skeletons 1.0 | https://github.com/KayKit-Game-Assets | `LICENSE.txt` de cada repositório (Kay Lousberg, CC0, crédito opcional) |
| `vuena` | Vuena | 8 Free Blocky Characters 1.1 | https://github.com/Vuena/free-low-poly-characters-cc0 | `LICENSE` e `LICENSE.txt` do repositório (CC0 só para a amostra grátis) |
| `gobkit` | Gobkit | Free Character Pack Vol.1 | https://gobkit.itch.io/gobkit-free-character-pack-vol-1 | `LICENSE.txt` do zip e a página do itch.io (Gobkit, CC0, sem crédito obrigatório) |

**Ficaram de fora:** Quaternius (a licença do site, QAL v1.0 de 28/08/2026, proíbe redistribuir os arquivos, e este
repositório é público), Mixamo (proíbe redistribuir), o "Shoplifter" do Gobkit (um ladrão não combina com a sala de aula)
e as armas e objetos na mão de todos os pacotes.

## Arquivos

| Arquivo | Pacote | Origem | Licença |
| :--- | :--- | :--- | :--- |
| `models/kenney-male-a.glb` | Kenney | Models/GLB format/character-male-a.glb | CC0-1.0 |
| `models/kenney-male-b.glb` | Kenney | Models/GLB format/character-male-b.glb | CC0-1.0 |
| `models/kenney-male-c.glb` | Kenney | Models/GLB format/character-male-c.glb | CC0-1.0 |
| `models/kenney-male-d.glb` | Kenney | Models/GLB format/character-male-d.glb | CC0-1.0 |
| `models/kenney-male-e.glb` | Kenney | Models/GLB format/character-male-e.glb | CC0-1.0 |
| `models/kenney-male-f.glb` | Kenney | Models/GLB format/character-male-f.glb | CC0-1.0 |
| `models/kenney-male-g.glb` | Kenney | Models/GLB format/character-male-g.glb | CC0-1.0 |
| `models/kenney-female-a.glb` | Kenney | Models/GLB format/character-female-a.glb | CC0-1.0 |
| `models/kenney-female-b.glb` | Kenney | Models/GLB format/character-female-b.glb | CC0-1.0 |
| `models/kenney-female-c.glb` | Kenney | Models/GLB format/character-female-c.glb | CC0-1.0 |
| `models/kenney-female-d.glb` | Kenney | Models/GLB format/character-female-d.glb | CC0-1.0 |
| `models/kenney-female-e.glb` | Kenney | Models/GLB format/character-female-e.glb | CC0-1.0 |
| `models/kenney-female-f.glb` | Kenney | Models/GLB format/character-female-f.glb | CC0-1.0 |
| `models/kenney-worker.glb` | Kenney | Models/GLB format/character-worker.glb | CC0-1.0 |
| `models/kenney-soldier.glb` | Kenney | Models/GLB format/character-soldier.glb | CC0-1.0 |
| `models/kenney-knight.glb` | Kenney | Models/GLB format/character-knight.glb | CC0-1.0 |
| `models/kenney-raider.glb` | Kenney | Models/GLB format/character-raider.glb | CC0-1.0 |
| `models/kenney-alien.glb` | Kenney | Models/GLB format/character-alien.glb | CC0-1.0 |
| `models/kenney-robot.glb` | Kenney | Models/GLB format/character-robot.glb | CC0-1.0 |
| `models/kenney-zombie.glb` | Kenney | Models/GLB format/character-zombie.glb | CC0-1.0 |
| `models/kaykit-barbarian.glb` | Kay Lousberg | Adventurers 1.0: Characters/gltf/Barbarian.glb | CC0-1.0 |
| `models/kaykit-knight.glb` | Kay Lousberg | Adventurers 1.0: Characters/gltf/Knight.glb | CC0-1.0 |
| `models/kaykit-mage.glb` | Kay Lousberg | Adventurers 1.0: Characters/gltf/Mage.glb | CC0-1.0 |
| `models/kaykit-rogue.glb` | Kay Lousberg | Adventurers 1.0: Characters/gltf/Rogue.glb | CC0-1.0 |
| `models/kaykit-rogue-hooded.glb` | Kay Lousberg | Adventurers 1.0: Characters/gltf/Rogue_Hooded.glb | CC0-1.0 |
| `models/kaykit-skeleton-mage.glb` | Kay Lousberg | Skeletons 1.0: Characters/gltf/Skeleton_Mage.glb | CC0-1.0 |
| `models/kaykit-skeleton-minion.glb` | Kay Lousberg | Skeletons 1.0: Characters/gltf/Skeleton_Minion.glb | CC0-1.0 |
| `models/kaykit-skeleton-rogue.glb` | Kay Lousberg | Skeletons 1.0: Characters/gltf/Skeleton_Rogue.glb | CC0-1.0 |
| `models/kaykit-skeleton-warrior.glb` | Kay Lousberg | Skeletons 1.0: Characters/gltf/Skeleton_Warrior.glb | CC0-1.0 |
| `models/vuena-hero.glb` | Vuena | GLB/blocky_hero.glb | CC0-1.0 |
| `models/vuena-knight.glb` | Vuena | GLB/blocky_knight.glb | CC0-1.0 |
| `models/vuena-wizard.glb` | Vuena | GLB/blocky_wizard.glb | CC0-1.0 |
| `models/vuena-pirate.glb` | Vuena | GLB/blocky_pirate.glb | CC0-1.0 |
| `models/vuena-astronaut.glb` | Vuena | GLB/blocky_astronaut.glb | CC0-1.0 |
| `models/vuena-robot.glb` | Vuena | GLB/blocky_robot.glb | CC0-1.0 |
| `models/vuena-zombie.glb` | Vuena | GLB/blocky_zombie.glb | CC0-1.0 |
| `models/vuena-princess.glb` | Vuena | GLB/blocky_princess.glb | CC0-1.0 |
| `models/gobkit-office-lady.glb` | Gobkit | OfficeLady.glb | CC0-1.0 |
| `models/gobkit-schoolkid.glb` | Gobkit | Schoolkid.glb | CC0-1.0 |
| `models/gobkit-cashier.glb` | Gobkit | Cashier.glb | CC0-1.0 |
| `models/gobkit-food-courier.glb` | Gobkit | FoodCourier.glb | CC0-1.0 |
| `models/gobkit-grandma.glb` | Gobkit | GrandmaShopper.glb | CC0-1.0 |
| `models/gobkit-stock-clerk.glb` | Gobkit | StockClerk.glb | CC0-1.0 |
| `models/gobkit-store-manager.glb` | Gobkit | StoreManager.glb | CC0-1.0 |
| `textures/gobkit-b70f147c-256.png` | Gobkit | paleta de 7 personagens, tirada dos GLB | CC0-1.0 |
| `textures/gobkit-b70f147c-512.png` | Gobkit | paleta de 7 personagens, tirada dos GLB | CC0-1.0 |
| `textures/kaykit-176edb2b-256.png` | Kay Lousberg | paleta de 2 personagens, tirada dos GLB | CC0-1.0 |
| `textures/kaykit-176edb2b-512.png` | Kay Lousberg | paleta de 2 personagens, tirada dos GLB | CC0-1.0 |
| `textures/kaykit-1866934f-256.png` | Kay Lousberg | paleta de kaykit:mage, tirada dos GLB | CC0-1.0 |
| `textures/kaykit-1866934f-512.png` | Kay Lousberg | paleta de kaykit:mage, tirada dos GLB | CC0-1.0 |
| `textures/kaykit-4097ba17-256.png` | Kay Lousberg | paleta de 4 personagens, tirada dos GLB | CC0-1.0 |
| `textures/kaykit-4097ba17-512.png` | Kay Lousberg | paleta de 4 personagens, tirada dos GLB | CC0-1.0 |
| `textures/kaykit-72612cb8-256.png` | Kay Lousberg | paleta de kaykit:knight, tirada dos GLB | CC0-1.0 |
| `textures/kaykit-72612cb8-512.png` | Kay Lousberg | paleta de kaykit:knight, tirada dos GLB | CC0-1.0 |
| `textures/kaykit-765eb454-256.png` | Kay Lousberg | paleta de kaykit:barbarian, tirada dos GLB | CC0-1.0 |
| `textures/kaykit-765eb454-512.png` | Kay Lousberg | paleta de kaykit:barbarian, tirada dos GLB | CC0-1.0 |
| `textures/kenney-c8893935-256.png` | Kenney | paleta de 20 personagens, tirada dos GLB | CC0-1.0 |
| `textures/kenney-c8893935-512.png` | Kenney | paleta de 20 personagens, tirada dos GLB | CC0-1.0 |
| `textures/vuena-4183d381-256.png` | Vuena | paleta de 8 personagens, tirada dos GLB | CC0-1.0 |
| `textures/vuena-4183d381-512.png` | Vuena | paleta de 8 personagens, tirada dos GLB | CC0-1.0 |
| `textures/vuena-d079abe2-256.png` | Vuena | brilho (emissive) de 8 personagens, tirada dos GLB | CC0-1.0 |
| `textures/vuena-d079abe2-512.png` | Vuena | brilho (emissive) de 8 personagens, tirada dos GLB | CC0-1.0 |
