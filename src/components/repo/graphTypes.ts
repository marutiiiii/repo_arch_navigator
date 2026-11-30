export interface FolderData {
  id: string;
  label: string;
  is_folder: boolean;
  child_count: number;
  is_entry: boolean;
  is_dead: boolean;
  tag: string;
  children: string[];
  onDrillDown: (folder: string) => void;
}
