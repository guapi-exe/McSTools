# Desktop Bedrock state data

`src-tauri/data/bedrock_blocks_b2j.json` and `bedrock_blocks_j2b.json` incorporate
the [PrismarineJS/minecraft-data Bedrock 1.21.111 snapshot](https://github.com/PrismarineJS/minecraft-data/tree/b43925ca90babfd63745de4bbcd84feb35c1b40c/data/bedrock/1.21.111).
Upstream [declares MIT](https://github.com/PrismarineJS/minecraft-data#license) and notes the provenance of some data from community wikis. The notice below covers the upstream contribution, not unrelated code or assets.

`scripts/sync-bedrock-states.mjs` pins the SHA-256 digests of `blocksB2J.json`, `blocksJ2B.json` and `blockStates.json`. Run `node scripts/sync-bedrock-states.mjs <path-to-1.21.111> --check` against the unmodified snapshot (LF). No network connection is required at build or run time. Without `--check` it updates the two tables in place. Keep the previous B2J table as input to preserve historical aliases. The project supplies compatibility aliases for grass and flower pots; position-dependent plants, liquids and connections are handled separately in Rust.

The snapshot verifies the types and palette vocabulary of this particular target, not all possible source states or the behavior of newer game versions.

## MIT License

Copyright (c) PrismarineJS/minecraft-data contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
