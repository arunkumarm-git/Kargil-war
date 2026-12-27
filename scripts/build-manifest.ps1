# Rebuilds models/manifest.json from runtime .glb/.gltf/.fbx files inside models/<category>/
$categories = @('characters', 'weapons', 'equipment', 'props', 'structures', 'vehicles', 'nature')
$entries = @()
foreach ($cat in $categories) {
  $dir = Join-Path "models" $cat
  if (Test-Path $dir) {
    Get-ChildItem -Path $dir -File | Where-Object { $_.Extension -in '.glb', '.gltf', '.fbx' } | ForEach-Object {
      $entries += "models/$cat/$($_.Name)"
    }
  }
}
$json = $entries | ConvertTo-Json
if (-not $entries) { $json = "[]" }
Set-Content -Path "models/manifest.json" -Value $json -Encoding UTF8
Write-Output "Updated models/manifest.json with $($entries.Count) assets."
