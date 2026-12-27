// This module is imported only when switching the materials panel to charts.
import { init, use } from 'echarts/core'
import { BarChart, PieChart } from 'echarts/charts'
import { DataZoomInsideComponent, GridComponent, LegendScrollComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'

use([CanvasRenderer, BarChart, PieChart, GridComponent, TooltipComponent,
  LegendScrollComponent, DataZoomInsideComponent])
export { init }
