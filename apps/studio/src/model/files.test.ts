import { expect, test } from "vitest";
import { buildFileTree, fileIconKind, isFolderValue } from "./files.ts";

test("buildFileTree builds a folder-first sorted hierarchy from relative paths", () => {
  const { items, folders } = buildFileTree([
    "scene.ts",
    "data.json",
    "components/Header.tsx",
    "components/Footer.tsx",
    "lib/utils/math.ts",
  ]);
  expect(folders).toEqual(["dir:components", "dir:lib", "dir:lib/utils"]);
  expect(items).toEqual([
    {
      value: "dir:components",
      label: "components",
      icon: "folder",
      items: [
        { value: "components/Footer.tsx", label: "Footer.tsx", icon: "code" },
        { value: "components/Header.tsx", label: "Header.tsx", icon: "code" },
      ],
    },
    {
      value: "dir:lib",
      label: "lib",
      icon: "folder",
      items: [
        {
          value: "dir:lib/utils",
          label: "utils",
          icon: "folder",
          items: [{ value: "lib/utils/math.ts", label: "math.ts", icon: "code" }],
        },
      ],
    },
    { value: "data.json", label: "data.json", icon: "json" },
    { value: "scene.ts", label: "scene.ts", icon: "code" },
  ]);
  expect(isFolderValue("dir:components")).toBe(true);
  expect(isFolderValue("scene.ts")).toBe(false);
  expect(fileIconKind("notes.txt")).toBe("file");
});
