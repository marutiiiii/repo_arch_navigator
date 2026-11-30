from pathlib import Path
from fnmatch import fnmatchcase

def build_file_tree(files, repo_path):
    """
    Convert a flat list of absolute paths into a nested JSON tree
    that the React FileTree component can render.

    Each node is:  { name, type: "folder"|"file", children?: [...] }
    """
    root: dict = {"name": "root", "type": "folder", "children": []}

    for abs_path in files:
        # Make path relative and normalise separators
        rel = Path(abs_path).relative_to(repo_path).as_posix()
        parts = rel.split("/")

        current = root
        for i, part in enumerate(parts):
            is_last = i == len(parts) - 1

            if is_last:
                current["children"].append({"name": part, "type": "file"})
            else:
                # Find or create the folder node
                found = None
                for child in current.get("children", []):
                    if child["type"] == "folder" and child["name"] == part:
                        found = child
                        break
                if not found:
                    found = {"name": part, "type": "folder", "children": []}
                    current["children"].append(found)
                current = found

    # Return just the children of the virtual root
    return root["children"]

def detect_roles(files, repo_path, overrides=None):
    """Assign a system role to each file based on heuristics."""
    roles = {}
    for file in files:
        relative = Path(file).relative_to(repo_path).as_posix()
        explicit = next((role for pattern, role in (overrides or {}).items() if fnmatchcase(relative, pattern)), None)
        if explicit:
            roles[file] = explicit
            continue
        f_lower = relative.lower()
        if "src/components" in f_lower or "src/pages" in f_lower or "src/views" in f_lower or f_lower.endswith((".tsx", ".jsx", ".html", ".css")):
            roles[file] = "Frontend"
        elif "db/" in f_lower or "models/" in f_lower or f_lower.endswith((".sql", ".prisma")):
            roles[file] = "Database"
        elif "ai/" in f_lower or "ml/" in f_lower or "langchain" in f_lower or f_lower.endswith(".ipynb"):
            roles[file] = "AI/ML"
        elif f_lower.endswith((".json", ".yml", ".yaml", "dockerfile", ".toml", ".ini", ".env.example", ".txt", ".md")):
            roles[file] = "Config"
        else:
            roles[file] = "Unclassified"
    return roles
