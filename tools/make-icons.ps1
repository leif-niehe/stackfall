# Draws the app icons (PNG) with Windows' built-in graphics library.
# Run from the repo folder:  powershell -ExecutionPolicy Bypass -File tools\make-icons.ps1
Add-Type -AssemblyName System.Drawing

$outDir = Join-Path $PSScriptRoot '..\icons'
New-Item -ItemType Directory -Force $outDir | Out-Null

# 5x5 picture: a T piece falling onto a small stack. '.' = empty.
$pattern = @(
  '.TTT.',
  '..T..',
  '.....',
  'I.OOZ',
  'ISOOZ'
)
$colors = @{
  'I' = '#3ad6f0'; 'O' = '#ffd84f'; 'T' = '#b061ff'
  'S' = '#4fe07a'; 'Z' = '#ff5a7a'
}

function New-RoundedPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

# $roundBg: rounded background with transparent corners (normal icons)
# $content: share of the icon the blocks may fill (smaller for maskable icons)
function New-Icon([int]$size, [string]$file, [bool]$roundBg, [double]$content) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.Clear([System.Drawing.Color]::Transparent)

  $bgBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#0f1328'))
  if ($roundBg) {
    $g.FillPath($bgBrush, (New-RoundedPath 0 0 $size $size ($size * 0.22)))
  } else {
    $g.FillRectangle($bgBrush, 0, 0, $size, $size)
  }

  $cell = [math]::Floor($size * $content / 5)
  $origin = ($size - $cell * 5) / 2
  $gap = [math]::Max(1, $cell * 0.07)
  for ($row = 0; $row -lt 5; $row++) {
    for ($col = 0; $col -lt 5; $col++) {
      $ch = $pattern[$row][$col]
      if ($ch -eq '.') { continue }
      $x = $origin + $col * $cell + $gap
      $y = $origin + $row * $cell + $gap
      $s = $cell - 2 * $gap
      $brush = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml($colors["$ch"]))
      $path = New-RoundedPath $x $y $s $s ($s * 0.18)
      $g.FillPath($brush, $path)
      $shine = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        (New-Object System.Drawing.PointF $x, $y),
        (New-Object System.Drawing.PointF $x, ($y + $s)),
        [System.Drawing.Color]::FromArgb(90, 255, 255, 255),
        [System.Drawing.Color]::FromArgb(60, 0, 0, 0))
      $g.FillPath($shine, $path)
    }
  }

  $g.Dispose()
  $bmp.Save((Join-Path $outDir $file), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

New-Icon 192 'icon-192.png' $true 0.78
New-Icon 512 'icon-512.png' $true 0.78
New-Icon 512 'icon-maskable-512.png' $false 0.6
New-Icon 180 'apple-touch-icon.png' $false 0.7
Write-Output "Icons written to $outDir"
