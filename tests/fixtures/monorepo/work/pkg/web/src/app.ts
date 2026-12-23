export interface Props { title: string }
export function App(props: Props): string { return props.title }
export class Store { items: string[] = [] }
