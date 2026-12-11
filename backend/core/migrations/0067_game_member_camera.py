from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('core', '0066_game_custom_bars')]
    operations = [
        migrations.AddField(model_name='gamemember', name='camera', field=models.JSONField(blank=True, default=dict)),
        migrations.AddField(model_name='gamemember', name='goal_at', field=models.DateTimeField(blank=True, null=True)),
        migrations.AddField(model_name='tradinggame', name='race', field=models.JSONField(blank=True, default=dict)),
    ]
