[CmdletBinding()]
param()

$ErrorActionPreference='Stop'
$sha='76a170d2415cc2bab41874d2781a5b237266d7eb'
$tag='graveyard-tracewise-seed:76a170d'
$parent=[IO.Path]::GetTempPath()
$dir=Join-Path $parent ('tracewise-image-'+[guid]::NewGuid().ToString('N').Substring(0,10))
New-Item -ItemType Directory -Path $dir | Out-Null
$archive=Join-Path $dir 'tracewise.tar.gz'
$file=Join-Path $dir 'Dockerfile'
try {
  Invoke-WebRequest -Uri "https://codeload.github.com/Yash123443/TRACEWISE/tar.gz/$sha" -OutFile $archive -TimeoutSec 30
  $tree=@(tar -tzf $archive)
  if ($LASTEXITCODE -ne 0 -or ($tree | Where-Object { $_ -match '(^|/)\.npmrc$' })) { throw 'Archive could not be validated' }
  $prefix="TRACEWISE-$sha"
  foreach ($subdir in @('', 'Frontend/')) {
    $manifestText=tar -xOf $archive "$prefix/${subdir}package.json"
    if ($LASTEXITCODE -ne 0) { throw 'Manifest missing' }
    $manifest=($manifestText -join "`n") | ConvertFrom-Json
    if ($manifest.workspaces -or $manifest.overrides) { throw 'Unsupported project layout' }
    $lockText=tar -xOf $archive "$prefix/${subdir}package-lock.json"
    if ($LASTEXITCODE -ne 0) { throw 'Lockfile missing' }
    $lock=($lockText -join "`n") | ConvertFrom-Json -AsHashtable
    foreach ($key in $lock.packages.Keys) {
      if ($key -eq '') { continue }
      $entry=$lock.packages[$key]
      if ($entry.link -or $entry.inBundle -or $entry.resolved -notmatch '^https://registry\.npmjs\.org/[^\s?#]+\.tgz$' -or $entry.integrity -notmatch '^sha(512|1)-[A-Za-z0-9+/=]+$') { throw 'Lockfile entry is outside the npm registry profile' }
    }
  }
  @'
FROM node:22-alpine
LABEL org.opencontainers.image.source="https://github.com/Yash123443/TRACEWISE" org.opencontainers.image.revision="76a170d2415cc2bab41874d2781a5b237266d7eb"
RUN install -d -o 1000 -g 1000 /opt/tracewise
COPY --chown=1000:1000 tracewise.tar.gz /tmp/tracewise.tar.gz
USER 1000:1000
WORKDIR /opt/tracewise
RUN tar -xzf /tmp/tracewise.tar.gz --strip-components=1 && rm /tmp/tracewise.tar.gz
RUN npm ci --include=dev --ignore-scripts --no-audit --no-fund --maxsockets=2 --fetch-retries=2 --fetch-retry-mintimeout=1000 --fetch-retry-maxtimeout=5000 --fetch-timeout=15000 --registry=https://registry.npmjs.org --cache=/tmp/npm-seed-cache && npm --prefix Frontend ci --include=dev --ignore-scripts --no-audit --no-fund --maxsockets=2 --fetch-retries=2 --fetch-retry-mintimeout=1000 --fetch-retry-maxtimeout=5000 --fetch-timeout=15000 --registry=https://registry.npmjs.org --cache=/tmp/npm-seed-cache && rm -rf /tmp/npm-seed-cache
'@ | Set-Content -LiteralPath $file -Encoding utf8
  docker build --pull=false --progress=plain --tag $tag $dir
  if ($LASTEXITCODE -ne 0) { throw 'Image build failed' }
  docker image inspect $tag --format '{{.Id}}'
} finally {
  foreach ($path in @($archive,$file,$dir)) { if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path } }
}
