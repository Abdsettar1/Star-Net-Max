/** Public types shared across the browser-chrome sub-components. */

export interface Tab {
  id: string
  title: string
  url: string
  favicon?: string
  isLoading: boolean
  isSecure: boolean
  content?: "home" | "web" | "app" | "search"
}

export interface SecurityInfo {
  show: boolean
  type: "secure" | "warning" | "danger"
}
