import { ChevronDown, ChevronRight, Folder, FolderOpen, Layers } from 'lucide-react';
import { useState } from 'react';

export function FilesTreeSidebar({ items = [], selectedNode, onSelectNode }) {
  const [collapsedDepts, setCollapsedDepts] = useState({});

  const departments = [];
  const deptMap = new Map();

  for (const item of items) {
    const deptKey = item.departmentName || 'General';
    if (!deptMap.has(deptKey)) {
      const bucket = {
        key: deptKey,
        name: deptKey,
        count: 0,
        folders: new Map(),
      };
      deptMap.set(deptKey, bucket);
      departments.push(bucket);
    }
    const deptBucket = deptMap.get(deptKey);
    deptBucket.count += 1;

    const folderKey = item.taskNumber || item.subfolder || 'General Files';
    const folderLabel = item.taskNumber
      ? item.taskNumber
      : folderKey;
    if (!deptBucket.folders.has(folderKey)) {
      deptBucket.folders.set(folderKey, {
        key: `${deptKey}::${folderKey}`,
        name: folderLabel,
        subtitle: item.taskTitle || '',
        deptName: deptKey,
        taskNumber: item.taskNumber || null,
        subfolder: !item.taskNumber ? folderKey : null,
        count: 0,
      });
    }
    deptBucket.folders.get(folderKey).count += 1;
  }

  departments.sort((a, b) => a.name.localeCompare(b.name));

  const toggleDept = (deptKey) => {
    setCollapsedDepts((prev) => ({ ...prev, [deptKey]: !prev[deptKey] }));
  };

  return (
    <aside className="rounded-xl border border-slate-200 bg-white shadow-xs lg:col-span-3 lg:sticky lg:top-3 lg:self-start">
      <header className="border-b border-slate-100 px-4 py-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          Folder Tree
        </h2>
      </header>

      <div className="space-y-1 p-2.5 text-xs">
        <button
          type="button"
          onClick={() => onSelectNode({ type: 'all' })}
          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 font-medium transition ${
            selectedNode.type === 'all'
              ? 'bg-slate-900 text-white'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <span className="flex items-center gap-2 truncate">
            <Layers className="h-3.5 w-3.5 shrink-0" />
            <span>All Workspace Files</span>
          </span>
          <span
            className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
              selectedNode.type === 'all'
                ? 'bg-slate-800 text-slate-100'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            {items.length}
          </span>
        </button>

        {departments.map((dept) => {
          const isCollapsed = Boolean(collapsedDepts[dept.name]);
          const isDeptSelected =
            selectedNode.type === 'department' && selectedNode.departmentName === dept.name;
          const folderList = [...dept.folders.values()].sort((a, b) =>
            a.name.localeCompare(b.name)
          );

          return (
            <div key={dept.key} className="pt-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => toggleDept(dept.name)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label={`Toggle ${dept.name}`}
                >
                  {isCollapsed ? (
                    <ChevronRight className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onSelectNode({ type: 'department', departmentName: dept.name })}
                  className={`flex min-w-0 flex-1 items-center justify-between rounded-lg px-2 py-1.5 font-medium transition ${
                    isDeptSelected
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    {isCollapsed ? (
                      <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    ) : (
                      <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    )}
                    <span className="truncate">{dept.name}</span>
                  </span>
                  <span
                    className={`ml-1.5 shrink-0 rounded-full px-1.5 py-0.5 text-[10px] ${
                      isDeptSelected
                        ? 'bg-slate-800 text-slate-100'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {dept.count}
                  </span>
                </button>
              </div>

              {!isCollapsed && (
                <div className="ml-5 mt-0.5 space-y-0.5 border-l border-slate-200 pl-2">
                  {folderList.map((folder) => {
                    const isFolderSelected =
                      selectedNode.type === 'folder' && selectedNode.key === folder.key;
                    return (
                      <button
                        key={folder.key}
                        type="button"
                        onClick={() => onSelectNode({ type: 'folder', ...folder })}
                        className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left transition ${
                          isFolderSelected
                            ? 'bg-slate-100 font-semibold text-slate-900'
                            : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                        }`}
                        title={folder.subtitle || folder.name}
                      >
                        <span className="truncate font-mono text-[11px]">{folder.name}</span>
                        <span className="ml-1 shrink-0 text-[10px] text-slate-400">
                          {folder.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
