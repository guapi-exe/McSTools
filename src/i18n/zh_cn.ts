export default {
  mapImage2d: {
    fileName: '文件名',
    resolution: '分辨率',
    selectImageFile: '选择图片文件',
    uploadImageTip: '请先上传源图片',
    exportWidth: '导出宽度',
    exportHeight: '导出高度',
    suggestSameRatio: '建议和原尺寸保持同比例',
    enableDithering: '启用抖动算法',
    ditheringHint: '通过颜色抖动提升画面细节表现',
    ditheringTooltip: '使用Floyd-Steinberg算法进行误差扩散，优化色彩过渡',
    airBlock: '空气方块',
    airBlockHint: '将透明SRGBA替换为空气方块',
    airBlockTooltip: '减少整体工作量，改变风格',
    refresh: '刷新',
    exportSchematic: '导出蓝图',
    exportImage: '导出图片',
    blockSelector: '方块选择器',
    processingImage: '正在处理图像...',
    waitingForImage: '等待输入图像...',
    exportToType: '导出到指定类型蓝图.',
    mainType: '主类型',
    subType: '子类型',
    axisOrientation: '法线轴朝向',
    max3dHeight: '立体最大高度',
    cancel: '取消',
    confirmExport: '确认导出'
  },
  redStoneMusic: {
    unimplemented: '未实现。'
  },
  localData: {
    clickToExpandFilter: '点击展开筛选条件',
    keywordFilter: '关键词筛选',
    inputBlueprintNameOrDesc: '输入蓝图名称或描述',
    filter: {
      type: '蓝图类型',
      allTypes: '全部类型',
      gameVersion: '游戏版本',
      allVersions: '全部版本',
    },
    toolbar: {
      total: '共 {count} 个蓝图',
      perPage: '每页',
      jumpTo: '跳至',
      pageUnit: '页',
      go: '跳转',
      sortNewest: '最近创建',
      sortOldest: '最早创建',
      sortUpdated: '最近修改',
      sortName: '按名称',
    },
    allBlueprints: '全部蓝图',
    createCategory: '创建分类',
    createNewCategory: '创建新分类',
    tagName: '标签名称',
    cancel: '取消',
    create: '创建',
    confirmDelete: '确认删除',
    confirmDeleteBlueprint: '确定要永久删除蓝图',
    confirmDeleteCategory: '确定要删除分类',
    thisActionCannotBeUndone: '此操作不可恢复！',
    exitMultiSelect: '退出多选',
    multiSelect: '多选',
    batchExport: '批量导出',
    batchDelete: '批量删除',
    confirmBatchDeleteBlueprints: '确定要永久删除选中的 {count} 个蓝图吗？',
    deleteSuccess: '已删除 {count} 个蓝图',
    deleteFailed: '删除失败：{error}',
    selectAll: '全选',
    clearAll: '取消全选',
    unparsed: '未解析',
    currentVersion: '当前版本',
    export: '导出',
    loadingMore: '正在加载更多数据...',
    noMoreData: '已经到底了，没有更多数据啦~'
  },
  webData: {
    clickToExpandFilter: '点击展开筛选条件',
    keywordFilter: '关键词筛选',
    inputBlueprintNameOrDesc: '输入蓝图名称或描述',
    blueprintType: '蓝图类型',
    sortType: '排序方式',
    import: '导入',
    goTo: '前往',
    loadingMore: '正在加载更多数据...',
    noMoreData: '已经到底了，没有更多数据啦~',
    unparsed: '未解析'
  },
  toolsData: {
    loading: '加载结构中...',
    tooLarge: '该蓝图体积过大，尺寸{size}，是否确认加载;加载会占用大量内存，甚至导致崩溃',
    confirmLoad: '确认加载',
    confirmSave: '确认保存',
    noEditForType4: '建筑小帮手蓝图因特殊原因暂不提供修改，需要自行打开json修改即可！',
    saveWarning: '确定要保存更改，更改不会校验数据正确，请自行确认！',
    cancel: '取消',
    confirmSaveChange: '确认保存更改',
    loadFailed: '源数据读取失败:{error}',
    saveSuccess: '数据已确认保存',
    saveError: '发生了一个错误: {error}'
  },
  toolsHistory: {
    unparsed: '未解析',
    exportSchematic: '导出蓝图',
    diffCompare: '差异对比',
    currentRequirements: '当前材料需求',
    diffRequirements: '材料需求差异对比'
  },  
  toolsConvert: {
    longTimeTip: '大型蓝图的转换耗时可能过长请耐心等待',
    extType: '后缀类型',
    originSize: '原始大小',
    version: '版本',
      javaTargetVersion: 'Java目标版本',
      legacyTargetVersion: '旧版目标版本',
    subVersion: '适配子版本',
    oneClick: '一键转换',
    desc: '适配描述',
    fileInfo: '文件信息',
    fileInfoDesc: '选择要转换的蓝图文件，支持.litematic、.schematic、.mcstructure',
    selectFile: '选择文件',
    maxSize: '最大支持100MB',
    litematicTitle: '投影蓝图',
    litematicDesc: '适配 我的世界建筑投影蓝图格式',
    availableSubVersion: '可用子版本',
    exist: '已存在',
    existSubVersion: '存在子版本',
    gzipCompression: 'Gzip压缩',
    convertToThis: '转换到该格式',
    createTitle: '香草结构',
    createDesc: '适配与JE原版结构方块和机械动力',
    weTitle: '创世神',
    weDesc: '适配与新版1.16 + 创世神模组和最新版 axiom',
    bgTitle: '建筑小帮手',
    bgDesc: '适配与1.12 + 建筑小帮手 3个 变种格式蓝图',
    beTitle: 'MC BE',
    beDesc: '适配与1.18 + 我的世界BE原版 结构方块格式',
      mcEditTitle: '创世神旧版',
      mcEditDesc: '适配1.12及以下的 MCEdit .schematic 旧版格式',
    toLitematic: '转换为投影蓝图',
    toCreate: '转换为香草结构',
    toWE: '转换为创世神',
    toBG: '转换为建筑小帮手',
    toBE: '转换为MC BE',
    selectSubVersion: '选择子版本',
    selectSubVersionTip: '请选择要转换到的子版本。',
    cancel: '取消',
    confirm: '确定',
    startConfirm: '确认开始',
    exportConfirm: '确认导出',
    convertSuccess: '转换完毕，重新载入即可导出',
    error: '发生了一个错误:{error}',
    unknownTitle: '未知格式',
    unknownDesc: '未知格式描述',
    weSubVersion0: '0: WE最新格式',
    weSubVersion1: '1: WE 1.16-',
    bgSubVersion0: '0: 最新格式',
    bgSubVersion1: '1: 小帮手1.16+',
    bgSubVersion2: '2: 小帮手1.12+',
    convertToTargetVersion: '转换到目标版本',
    targetOutputVersion: '目标输出版本',
    hasSubVersion: '存在子版本'
  },
  toolsReplace: {
    idRequired: '必须输入方块ID',
    idFormat: '格式: 命名空间:方块名',
    propFormat: '每行格式应为 键=值',
    invalidIdFormat: '无效的方块ID格式',
    loadBlockError: '无法加载方块数据',
    quantityGreaterThanZero: '替换数量必须大于0',
    selectBlockAndTarget: '请先选择要替换的方块和替换目标',
    selectBlockAndTargetDetails: '请先选择要替换的方块和替换目标（精准模式）',
    replaceSuccess: '方块替换完成,请前往仓库中查看',
    replaceFailed: '替换操作失败',
    error: '发生了一个错误:{error}',
    briefMode: '简单模式',
    detailsMode: '精准模式',
    searchBlock: '查找方块',
    id: 'ID',
    replaceTo: '替换为（可输入ID或选择）',
    customId: '自定义ID',
    replaceQuantity: '替换数量',
    globalReplaceLocked: '全局替换已锁定: {block} 的需求量 {num}',
    selectBlockFirst: '请先选择要替换的方块',
    globalReplace: '全局替换',
    addToList: '添加列表',
    executeReplace: '执行替换',
    searchBlockWithProps: '查找方块（支持属性过滤）',
    blockIdLabel: '方块ID (例: minecraft:stone)',
    blockIdPlaceholder: '命名空间:方块名',
    blockPropsLabel: '方块属性',
    blockPropsPlaceholder: '每行一个属性，格式：键=值',
    blockPropsTooltip: '每行输入一个属性，例如：color=blue',
    preview: '实时预览',
    props: '属性',
    noRules: '暂无替换规则',
    mode: '模式',
    originalBlock: '原方块',
    newBlock: '新方块',
    quantity: '数量',
    action: '操作',
    defaultGlobal: '默认全局',
    delete: '删除',
    confirmReplace: '确认替换操作',
    replaceExportHint: '替换将导出为新蓝图',
    replacePreview: '即将替换 {count} 条方块规则',
    cancel: '取消',
    confirmExecute: '确认执行'
  },
  toolsSchematic: {
    basicInfo: '蓝图基本信息',
    id: 'ID',
    name: '名称',
    type: '类型',
    size: '尺寸',
    lmVersion: '投影格式版本',
    gameVersion: '游戏版本',
    status: '状态',
    deleted: '已删除',
    normal: '正常',
    creator: '创建者',
    unknown: '未知',
    version: '版本',
    updatedAt: '更新时间',
    tags: '蓝图标签',
    tagsHint: '输入后按回车添加标签',
    description: '蓝图描述',
    updateFile: '更新蓝图文件',
    uploadSuccess: '成功上传 {count} 个文件',
    uploadError: '发生错误',
    noSchematic: '未选取蓝图',
    editLmVersion: '修改投影版本',
    editLmVersionHint: '修改建筑投影，自身版本控制器',
    editGameVersion: '修改游戏版本',
    editGameVersionHint: '只显示方块状态 ID 发生变化的版本，修改后会同步写入蓝图的 DataVersion。',
    confirmGameVersion: '修改前请确认目标游戏版本；旧版 .schematic 仅更新蓝图元数据。',
    gameVersionUpdated: '游戏版本修改完毕',
    airBlocks: '空气方块',
    clearable: '可清除',
    clearAirBlocks: '清除空气方块',
    clearAirBlocksHint: '清除 BE 蓝图中的空气方块，并将对应索引改为 -1',
    confirmClearAirBlocks: '清除前请确认当前蓝图包含空气方块',
    clearAirBlocksSuccess: '空气方块清除完毕',
    targetVersion: '目标输出版本',
    confirmTargetVersion: '修改前确认你想要的目标版本',
    cancel: '取消',
    confirmEdit: '确认修改'
  },
  toolsSplit: {
    splitMethod: '分割方式',
    verticalSplit: '垂直分层',
    horizontalSplit: '水平区域',
    gridSplit: '网格划分',
    lengthX: '长度(X)',
    widthY: '宽度(Y)',
    xz: 'X×Z',
    error: '发生了一个错误: {error}',
    splitAlert: '切割过程中不要切换蓝图关闭页面，下载为一次性临时文件。',
    splitCount: '切割数量',
    originalSize: '原始尺寸',
    cannotSplit: '不足，无法分割为{count}份',
    executeSplit: '执行分割',
    splitSize: '分割后尺寸',
    splitResult: '分割结果',
    downloadAll: '打包下载',
    file: '个文件',
    download: '下载',
    splitResultHint: '执行分割后将在此显示结果',
    splitButtonHint: '点击左侧"执行分割"按钮生成切割后的文件',
    airFrame: '空气框架',
    airFrameHint: '为切割后的蓝图添加空气框架',
    airFrameTooltip: '添加空气框架防止切割后蓝图大小不一，但有可能会导致蓝图实体方块信息偏移错误'
  },
  toolsStats: {
    total: '共',
    material: '个材料',
    exportCsv: '导出csv',
    list: '列表',
    chart: '图表',
    materialName: '材料名称',
    count: '数量',
    percentage: '占比',
    noMaterialData: '暂无材料数据',
    moreRemaining: '滚动加载剩余 {count} 条',
    noChartData: '暂无数据可供图表展示'
  },
  toolsThreeD: {
    orbitMode: '环绕视角，点击切换到自由移动',
    flyMode: '自由移动，点击切换到环绕视角',
    preview: '结构预览',
    fitView: '适配视图',
    isometricView: '等距视图',
    focusSelection: '聚焦选区',
    grid: '参考网格',
    searchMaterials: '搜索材料名称或 ID',
    noMaterials: '无匹配材料',
    slice_all: '全部',
    slice_range: '逐层',
    slice_single: '单层',
    previousLayer: '上一层',
    nextLayer: '下一层',
    exportMenu: '导出',
    largeSizeSingleLayer: '蓝图尺寸过大已默认启用单层显示',
    error: '发生了一个错误: {error}',
    currentLayer: '当前层',
    singleLayer: '单层显示',
    singleLayerHint: '只显示选中当前层',
    loadingStructure: '加载结构中...',
    confirmLargeLoad: '该蓝图体积过大，尺寸{size}，是否确认加载;加载会占用大量内存，甚至导致崩溃',
    confirmLoad: '确认加载',
    hideMaterialList: '隐藏物品列表',
    showMaterialList: '显示物品列表',
    freeView: '自由视角',
    frontView: '前视图',
    sideView: '侧视图',
    topView: '俯视图',
    exportView: '导出视图',
    exportObjPackage: '导出 OBJ',
    objExportSelectDirectory: '选择 OBJ 资源包导出目录',
    objExporting: '正在导出 OBJ/MTL/贴图...',
    objExportCancel: '取消导出',
    objExportCancelled: '已取消 OBJ 导出',
    objExportPreparing: '正在准备导出文件...',
    objExportGeometryProgress: '正在写入几何：{built}/{total} 个分块，{triangles} 个三角面，已写入 {size}',
    objExportWritingMaterial: '正在写入材质文件...',
    objExportWritingTexture: '正在写入贴图资源...',
    objExportFinalizing: '正在完成导出...',
    objExportNoStructure: '结构预览尚未准备好',
    objExportEmpty: '当前结构没有可导出的几何数据',
    objExportSuccess: 'OBJ/MTL/贴图已导出成功（{triangles} 个三角面）',
    objExportError: 'OBJ 资源包导出失败：{error}',
    viewsNotReady: '视图尚未准备好',
    exportSuccess: '导出成功',
    exportError: '导出失败：{error}',
    annotation: '标注',
    blockId: 'ID',
    blockCoord: '坐标',
    blockProperties: '属性',
    containerItems: '容器内物品',
    size: '尺寸',
    author: '作者',
    version: '版本',
    ModelToSchem: '模型转蓝图',
    confirmModelExport: '确认导出',
    modelMapArtNotReady: '模型数据尚未加载完成',
    modelMapArtColorTableMissing: '地图画颜色配置尚未加载',
    modelMapArtNoConvertibleBlocks: '当前模型没有可用于地图画转换的方块',
    modelMapArtExportSuccess: '模型转蓝图成功，可前往仓库查看',
    modelMapArtExportError: '模型转蓝图失败：{error}',
    mainType: '主类型',
    subType: '子类型',
    axisOrientation: '法线轴朝向',
    max3dHeight: '立体最大高度',
    enableMapArt3d: '启用立体地图画',
    enableDithering: '启用抖动算法',
    replaceAir: '透明像素替换为空气'
  },
  common: {
    save: '保存',
    cancel: '取消',
    delete: '删除',
    edit: '编辑',
    create: '创建',
    search: '搜索',
    loading: '加载中...',
    success: '成功',
    error: '错误',
    confirm: '确认',
    back: '返回'
  },
  menu: {
    home: '首页',
    settings: '设置',
    about: '关于'
  },
  about: {
    title: '关于',
    version: '版本: v{version}',
    actions: {
      checkUpdate: '检测更新',
      changelog: '更新日志',
      github: 'GitHub',
      website: '官方网站',
      sponsor: '赞助项目',
      faq: '常见问题→'
    },
    description: {
      title: '软件说明',
      content: '软件使用 Tauri，后端基于 Rust，前端使用 Vue。\n分离化设计让软件性能得到保障，Rust 安全设计，性能更好，内存安全高效。'
    },
    schematicSite: {
      title: '蓝图站',
      description: '支持多种蓝图的网站，提供私有和公开多种模式，可以在线预览蓝图\n提供在线的蓝图转换功能，材料统计，可将网站中蓝图快速导入到本地',
      visit: '前往网站→'
    },
    tauri: {
      title: 'Tauri 2.0',
      tooltip: '软件基于 Tauri 2.0 开发制作',
      currentVersion: '当前版本: {version}'
    },
    license: {
      title: 'GNU Affero General Public License',
      tooltip: '允许修改和分发，但必须开源修改后的代码并保留版权声明，禁止未经授权商业使用',
      copyright: '© 2025 MCS Tools. All rights licensed under AGPL-3.0',
      viewLicense: '查看完整协议'
    },
    developers: {
      title: '核心开发人员',
      tooltip: '参与开发及代表明确遵守 AGPL V3 协议，改版、转发请注明所有开发人员和协议',
      author: '作者'
    }
  },
  home: {
    title: '蓝图工具箱',
    stats: {
      localSchematics: '本地蓝图总数',
      cloudSchematics: '云端蓝图总数',
      welcome: '欢迎回来'
    },
    upload: {
      title: '蓝图处理',
      dragDrop: '拖放文件或点击上传',
      supportedFormats: '支持格式：nbt、litematic、schem、json、mcstruct（最大50MB）允许多选',
      selectFile: '选择文件',
      uploadSuccess: '成功上传 {count} 个文件',
      uploadError: '发生错误：{error}'
    },
    supportedTypes: {
      title: '支持蓝图类型',
      vanilla: {
        title: '香草结构',
        desc: '我的世界原版支持的蓝图格式，机械动力也采用了这种格式'
      },
      buildingGadgets: {
        title: '建筑小帮手',
        desc: '科技包最常见的辅组建筑工具'
      },
      litematica: {
        title: '建筑投影（Litematica）',
        desc: '生电玩家活下去的必备工具'
      },
      worldEdit: {
        title: '创世神（WorldEdit）',
        desc: '老牌建筑工具，延用至今，新版axiom也采用了这种蓝图格式'
      },
      bedrock: {
        title: 'MC BE',
        desc: '我的世界BE采用的蓝图格式，目前未完全适配'
      }
    }
  },
  settings: {
    darkMode: '深色模式',
    lightMode: '浅色模式',
    title: '设置',
    tabs: {
      base: '基础设置',
      resource: '资源管理'
    },
    update: {
      title: '更新设置',
      autoUpdate: '启用自动更新',
      source: '更新来源',
      sourcePlaceholder: '选择或输入更新源',
      sourceNoData: '输入有效的HTTP地址'
    },
    debug: {
      title: '调试模式',
      enable: '启用调试模式',
      open: '开启调试',
      openDev: '开启调试DEV',
      tip: '调试模式入口仅在 Tauri 调试包中可用。请使用 `pnpm tauri:build:debug` 打包后，再到此处打开开发者工具。'
    },
    theme: {
      title: '跟随主题',
      autoTheme: '跟随系统主题'
    },
    resources: {
      title: '资源文件',
      clear: '清除资源文件（将删除所有资源文件，你存储的蓝图）',
      clearConfirm: '确认清除',
      clearWarning: '清除将导致数据全部丢失，建议先进行备份',
      openFolder: '打开资源文件夹',
      openFolderBtn: '打开目录'
    },
    language: {
      title: '语言设置',
      select: '语言选择'
    },
    resourceSetting: {
      title: '资源管理',
      refresh: '刷新',
      status: {
        installed: '已安装',
        notInstalled: '未安装',
        updateAvailable: '可更新',
        downloading: '下载中',
        unknown: '未知'
      },
      noDescription: '暂无描述',
      blocks: '方块',
      items: '物品',
      download: '下载',
      update: '更新',
      delete: '删除',
      noResources: '没有找到资源',
      deleteDialog: {
        title: '确认卸载',
        message: '确定要卸载资源 {name} 吗？',
        hint: '该操作将删除本地资源文件，可以重新下载。',
        cancel: '取消',
        confirm: '确认卸载'
      },
      toast: {
        downloading: '该资源正在下载中...'
      }
    }
  },
  updater: {
    dialog: {
      title: '发现新版本 {version}',
      releaseDate: '发布日期: {date}',
      downloading: '下载中',
      downloaded: '已下载',
      speed: '下载速度',
      eta: '预计剩余时间',
      unknownTotal: '总大小未知',
      calculating: '计算中...',
      almostDone: '即将完成',
      installingHint: '请勿关闭应用，正在完成安装',
      updateNow: '立即更新',
      remindLater: '稍后提醒',
      backgroundDownload: '后台下载'
    },
    restart: {
      title: '更新准备就绪',
      installedComplete: '已安装完成',
      autoRestart: '{seconds} 秒后自动重启',
      restartNow: '立即重启',
      restartLater: '稍后重启'
    },
    status: {
      waiting: '等待下载',
      preparing: '正在准备下载更新包',
      downloading: '正在下载更新包',
      downloadingUnknownSize: '正在下载更新包（总大小未知）',
      installing: '下载完成，正在安装更新',
      installedAutoRestart: '已安装完成，{seconds} 秒后自动重启'
    },
    toast: {
      foundVersion: '发现新版本: {version}，发布日期 {date}，更新说明：{body}',
      noVersion: '未发现新版本',
      notAvailable: '未找到可用更新',
      checkFailed: '检查更新失败: {error}',
      downloadFailed: '更新下载失败: {error}',
      restartingSoon: '更新完毕，即将自动重启'
    },
    units: {
      unknown: '未知'
    },
    time: {
      hoursMinutesSeconds: '{hours}小时 {minutes}分 {seconds}秒',
      minutesSeconds: '{minutes}分 {seconds}秒',
      seconds: '{seconds}秒'
    }
  },
  messages: {
    clearSuccess: '已清除资源文件，将在5秒后重启',
    error: '发生错误: {error}',
    fetchError: '获取原理图失败: {error}'
  },
  tools: {
    title: '蓝图编辑',
    upload: '上传蓝图',
    noSchematic: '未选取目标蓝图',
    schematicId: '蓝图ID: {id}',
    tabs: {
      schematic: '蓝图详情',
      history: '版本管理',
      split: '蓝图分割',
      replace: '方块替换',
      convert: '蓝图转换',
      data: '源数据查看',
      stats: '材料统计',
      threeD: '结构预览'
    },
    convert: {
      title: '蓝图转换',
      tip: '大型蓝图的转换耗时可能过长请耐心等待',
      oneClickConvert: '一键转换',
      convertToFormat: '转换到改格式',
      confirmStart: '确认开始',
      confirmExport: '确认导出',
      cancel: '取消',
      targetVersion: '目标输出版本',
      waitingTip: '大型蓝图转换需要一定时间等待',
      noParams: '无转换参数，大型蓝图转换需要一定时间等待',
      alreadyExists: '已存在',
      formats: {
        vanilla: {
          title: '香草结构蓝图',
          desc: '适配 Minecraft 原版结构方块格式',
          ext: 'nbt'
        },
        litematica: {
          title: '投影蓝图（Litematica）',
          desc: '适配 Minecraft 建筑投影蓝图格式',
          ext: 'litematic'
        },
        worldEdit: {
          title: '创世神（WorldEdit）',
          desc: '适配与新版1.16 + 创世神模组和最新版 axiom',
          ext: 'schem',
          versions: {
            latest: '0: WE最新格式',
            legacy: '1: WE 1.16-'
          }
        },
        buildingGadgets: {
          title: '建筑小帮手',
          desc: '适配与1.12 + 建筑小帮手 3个 变种格式蓝图',
          ext: 'json',
          versions: {
            latest: '0: 小帮手最新格式',
            modern: '1: 小帮手1.16+',
            legacy: '2: 小帮手1.12+'
          }
        },
        bedrock: {
          title: 'MC BE',
          desc: '适配与1.18 + 我的世界BE原版 结构方块格式',
          ext: 'mcstructure'
        }
      },
      meta: {
        extension: '扩展名',
        originalSize: '原始大小',
        version: '版本',
        subVersion: '子版本',
        exists: '已存在',
        gzipCompression: 'Gzip压缩',
        hasSubVersions: '存在子版本'
      }
    }
  },
  schematics: {
    title: '蓝图仓库',
    local: '本地蓝图',
    web: '网络蓝图',
    upload: '上传蓝图',
    source: '站点源',
    sites: {
      mcs: 'MCS:www.mcschematic.top',
      cms: 'CMS:www.creativemechanicserver.com'
    }
  },
  report: {
    title: '问题反馈',
    subtitle: '反馈渠道',
    tip: '有问题先不要盲目，乱求医。先尝试自己解决一下！',
    channels: {
      github: {
        title: 'GitHub Issue',
        desc: '通过GitHub Issue向我们反馈bug和问题'
      },
      qqGroup: {
        title: 'QQ群',
        desc: '加入官方QQ群反馈问题bug'
      },
      qqChannel: {
        title: 'QQ频道',
        desc: '加入官方QQ频道反馈问题bug'
      }
    },
    placeholder: '还莫有，这只是个占位符'
  },
  others: {
    title: '工具箱',
    tabs: {
      mapArt: '地图画',
      ModelToSchem: '模型转蓝图',
      redstoneMusic: '红石音乐',
      batchConvert: '批量转换'
    },
    modelToSCHEM: {
      tip: '基于地图画方块与颜色对照表，将当前已选蓝图模型投影并导出为地图画蓝图。',
      noSchematic: '未检测到当前蓝图，请先在蓝图相关页面选择并加载蓝图。',
      selectModelFile: '选择模型文件（OBJ / GLTF / GLB / STL）',
      mtlFileOptional: 'MTL 材质文件（可选）',
      textureFilesOptional: '纹理图片（可选，多选）',
      exportName: '导出文件名',
      loadingModel: '正在加载模型...',
      previewPlaceholder: '请先加载模型文件以开始预览',
      noModel: '请先选择并加载模型文件',
      previewNotReady: '预览尚未准备好，稍后再试',
      unsupportedFormat: '仅支持 OBJ / GLTF / GLB / STL 文件',
      loadError: '模型加载失败: {error}'
      ,voxelResolution: '体素分辨率(最大边长方块数)'
      ,sampleDensity: '表面采样密度'
      ,autoVoxelResolution: '根据模型大小自动调整体素分辨率'
      ,voxelAutoHint: '当前为自动分辨率模式，体素分辨率输入框不会生效'
      ,modelMetrics: '模型最大边长: {size}，三角面数: {triangles}'
      ,showVoxelPreview: '显示体素建筑预览'
      ,modelPreviewTitle: '原模型预览'
      ,voxelPreviewTitle: '体素建筑预览'
      ,refreshToPreview: '点击左侧“刷新”生成体素建筑预览'
      ,colorMatch: '色彩匹配算法'
      ,matchModeRgb: 'RGB欧式'
      ,matchModeWeighted: '加权距离'
      ,matchModeRedmean: 'Redmean'
      ,brightness: '亮度'
      ,contrast: '对比度'
      ,saturation: '饱和度'
      ,noSelectedBlocks: '请先在方块选择器中选择至少一种方块'
      ,noVoxelResult: '体素化结果为空，请提高分辨率或采样密度'
      ,voxelResult: '体素结果：{blocks} 方块，尺寸 {size}'
    }
  },
  individuation: {
    title: '个性化设置',
    opacity: {
      title: '不透明度',
      value: '{value}%'
    },
    theme: {
      title: '主题配色',
      options: {
        grey: '默认灰白',
        blue: '蔚蓝主题',
        darkBlue: '深蓝之夜',
        green: '清新绿意',
        orange: '活力橙',
        yellow: '菠萝黄',
        brown: '橡木棕',
        whiteDark: '暗夜白金',
        greyDark: '暗色模式'
      }
    },
    background: {
      title: '背景设置',
      imageInfo: '图片信息',
      fileName: '文件名',
      fileSize: '文件大小',
      resolution: '分辨率',
      layoutMode: '布局方式',
      layoutModes: {
        stretch: '拉伸',
        repeat: '平铺',
        contain: '适应',
        cover: '填充'
      },
      actions: {
        clear: '清除背景',
        refresh: '刷新背景',
        select: '选择背景文件'
      }
    },
    font: {
      title: '自定义字体设置',
      fontInfo: '字体信息',
      fileName: '文件名',
      fileSize: '文件大小',
      actions: {
        clear: '清除字体',
        refresh: '刷新字体',
        select: '选择字体文件'
      },
      effect: {
        title: '字体效果展示',
        content1: '中文字体演示',
        content2: '加粗效果：中文字体演示',
        content3: 'The quick brown fox jumps over the lazy dog.',
        content4: 'Italic style shows elegance in typography.',
        content5: '常规：0123456789',
        content6: '特殊样式：① 𝟙𝟚𝟛₄₅₆ ⓺⓻⓼⓽',
      }
    }
  }
} 
