#Requires -Version 7.2
using namespace System.Security.Cryptography

$ErrorActionPreference = 'Stop'
$request = [Console]::In.ReadToEnd() | ConvertFrom-Json
$name = 'Elysium.UpdateManifest.v1'
$provider = [CngProvider]::MicrosoftSoftwareKeyStorageProvider

if ([CngKey]::Exists($name, $provider)) {
    $key = [CngKey]::Open($name, $provider, [CngKeyOpenOptions]::Silent)
} elseif ($request.initialize -eq $true -and !$request.expected) {
    # Use a named, per-user signing key. Never replace an existing key or pin.
    $options = [CngKeyCreationParameters]::new()
    $options.Provider = $provider
    $options.ExportPolicy = [CngExportPolicies]::None
    $options.KeyUsage = [CngKeyUsages]::Signing
    $key = [CngKey]::Create([CngAlgorithm]::ECDsaP256, $name, $options)
} else {
    throw 'The update signing key is missing. Use the original Windows publisher account.'
}

try {
    if ($key.IsMachineKey -or $key.ExportPolicy -ne [CngExportPolicies]::None -or
        $key.KeyUsage -ne [CngKeyUsages]::Signing -or $key.Algorithm -ne [CngAlgorithm]::ECDsaP256) {
        throw 'Unexpected Windows key settings.'
    }
    $signer = [ECDsaCng]::new($key)
    try {
        $public = [Convert]::ToBase64String($signer.ExportSubjectPublicKeyInfo())
        if ($request.expected -and $request.expected -cne $public) {
            throw 'The Windows signing key does not match the pinned public key.'
        }
        if ($request.initialize -eq $true) {
            [Console]::WriteLine($public)
            return
        }
        if (!$request.expected -or $request.message -cnotmatch '^\{"version":"[0-9]+\.[0-9]+\.[0-9]+","size":[1-9][0-9]*,"digest":"[A-Za-z0-9+/]{43}="\}\z') {
            throw 'Expected a Windows release manifest.'
        }
        $bytes = [Text.Encoding]::UTF8.GetBytes($request.message)
        $signature = $signer.SignData($bytes, [HashAlgorithmName]::SHA256, [DSASignatureFormat]::IeeeP1363FixedFieldConcatenation)
        [Console]::WriteLine([Convert]::ToBase64String($signature))
    } finally {
        $signer.Dispose()
    }
} finally {
    $key.Dispose()
}
