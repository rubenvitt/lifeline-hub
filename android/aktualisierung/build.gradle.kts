// Gemeinsamer Updater der Android-Apps (LLH-2373, ADR-0150): Prüfen, Laden und Installieren einer
// APK aus einem Kanal-Release auf GitHub. Herausgelöst aus `:app` (Entwurf D9 der Hülle); die
// Lifeline-App und die Helfer-App binden ihn mit je einem `Updateprofil` ein. Die Entscheidungen
// (was neuer ist, wann installiert wird) stehen im Kern `dev.rubeen.lifeline:kern`.
plugins {
    alias(libs.plugins.android.library)
}

android {
    namespace = "dev.rubeen.lifeline.aktualisierung"
    // Wie `:app` und `:helfer` (android/app/build.gradle.kts).
    compileSdk {
        version = release(37) { minorApiLevel = 1 }
    }

    defaultConfig {
        minSdk = 29
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

dependencies {
    // `Kanal`, `Updatemanifest`, `Updatestand`, `Updateentscheidung`, `Installzeitpunkt` stehen in
    // der API des Updaters.
    api("dev.rubeen.lifeline:kern")
    implementation(libs.core.ktx)
    implementation(libs.kotlinx.coroutines.android)
    api(libs.work.runtime)
}
