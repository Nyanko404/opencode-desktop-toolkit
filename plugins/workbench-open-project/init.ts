import plugin from "@opencode/plugin"

export default plugin.defineWindow((ctx) => {
  const workspace = ctx.GetService("Workspace")
  const composer = ctx.GetService("Composer")
  const dialog = ctx.GetService("Dialog")
  const toast = ctx.GetService("Toast")

  function openProject() {
    const directory = composer.Directory()
    if (!directory) return
    const apps = workspace.OpenInApps()
    if (!apps.length) {
      toast.Info("找不到可開啟專案的應用程式")
      return
    }
    task.spawn(async () => {
      const id = await dialog.SelectAsync({
        title: "用應用程式開啟專案",
        options: apps.map(app => ({value: app.id, label: app.name}))
      })
      if (id && composer.Directory() === directory && apps.some(app => app.id === id)) {
        workspace.OpenIn(id, directory)
      }
    })
  }

  ctx.AddCommand({id: "open-project", title: "用編輯器或檔案總管開啟專案", group: "工作台", slash: {name: "open-project"}, run: openProject})
})

