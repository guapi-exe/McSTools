import {ref} from "vue";

export const activeTab = ref('home')

export const navItems = [
    { icon: 'mdi-view-dashboard-outline', title: 'desktop.workspace', value: 'home' },
    { icon: 'mdi-pencil-ruler-outline', title: 'tools.title', value: 'tools' },
    { icon: 'mdi-folder-multiple-outline', title: 'desktop.library', value: 'schematic' },
    { icon: 'mdi-toolbox-outline', title: 'others.title', value: 'others' },
    { icon: 'mdi-palette-outline', title: 'individuation.title', value: 'individuation' },
    { icon: 'mdi-message-alert-outline', title: 'report.title', value: 'report' },
    { icon: 'mdi-information-outline', title: 'menu.about', value: 'about' },
]
