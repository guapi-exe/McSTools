// The numeric desktop enum and the site's string enum have different orders.
export const blueprintFormats = [
  {id: 1, title: 'Create', extension: 'nbt', source: 'create', icon: 'mdi-cog-outline', ink: '#a35b21'},
  {id: 2, title: 'Litematica', extension: 'litematic', source: 'litematica', icon: 'mdi-layers-triple-outline', ink: '#346ec0'},
  {id: 3, title: 'WorldEdit', extension: 'schem', source: 'world_edit', icon: 'mdi-axe', ink: '#bc5338'},
  {id: 4, title: 'Building Gadgets', extension: 'json', source: 'building_gadgets', icon: 'mdi-hammer-wrench', ink: '#087a83'},
  {id: 5, title: 'Bedrock', extension: 'mcstructure', source: 'bedrock_edition', icon: 'mdi-cube-outline', ink: '#308057'},
  {id: 6, title: 'MCEdit', extension: 'schematic', source: 'mcedit', icon: 'mdi-grid', ink: '#876629'},
  {id: 7, title: 'Axiom', extension: 'bp', source: 'axiom', icon: 'mdi-vector-square', ink: '#7854bb'},
]

export const localFormat = (type: number) => blueprintFormats.find(item => item.id === type)
