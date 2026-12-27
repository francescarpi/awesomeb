export interface IImportedUrl {
  title: string;
  url: string;
  dateAdded?: number;
}

export interface IImportedFolder {
  title: string;
  children: IImportedNode[];
  dateAdded?: number;
}

export type IImportedNode = IImportedUrl | IImportedFolder;

export interface IImportedBookmarks {
  bar: IImportedNode[];
  other: IImportedNode[];
}
