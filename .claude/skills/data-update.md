# Skill: 更新数据

## 触发条件
用户说"更新数据"、"刷新清单"、"重新转换数据"、"导入新的 Excel"

## 步骤
1. 确认原始 Excel 文件已放入正确目录：
   - 碳排放 → `data/` 目录（文件名格式：`中国省级分部门碳排放清单（XXXX）.xlsx`）
   - 能源清单 → `data2/` 目录（文件名格式：`中国省级分部门能源清单（XXXX）.xlsx`）
2. 执行转换：
   ```bash
   node scripts/convert_inventory.mjs
   ```
3. 验证输出文件是否生成/更新：
   ```bash
   ls -la data/carbon-inventory.json data/energy-inventory.json
   ```
4. 验证数据年份覆盖：
   ```bash
   head -c 500 data/carbon-inventory.json | grep -o '"years":\[[^]]*\]'
   ```

## 注意事项
- JSON 文件约 2MB+，JS 回退文件也同步生成
- 能源清单 JS 文件约 20MB，转换较慢（耐心等待）
- 转换完成后无需重启服务器即可生效（下次查询会自动 fetch 新数据）
- 若需更新到仓库：`git add data/carbon-inventory.* data/energy-inventory.* && git commit -m "更新数据至 XXXX 年"`
