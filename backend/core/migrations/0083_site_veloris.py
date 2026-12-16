from django.db import migrations, models


def rename(apps, schema_editor):
    # (the site was first kept as "velorischarts"; the VelorisCharts admin's lists go by "veloris")
    for name in ("FailedRequest", "StrategyRun"):
        apps.get_model("core", name).objects.filter(site="velorischarts").update(site="veloris")


class Migration(migrations.Migration):
    dependencies = [("core", "0082_strategy_runs")]
    operations = [migrations.RunPython(rename, migrations.RunPython.noop)]
